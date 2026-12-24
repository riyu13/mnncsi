import express from 'express';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOCAL_DB_DIR = path.resolve(__dirname, 'data');
const LOCAL_DB_FILE = path.resolve(LOCAL_DB_DIR, 'shared-db.json');

const MAX_RESULTS = 500;
const MAX_STUDENTS = 1000;
const CACHE_TTL_MS = 8000;
const MAX_GITHUB_RETRIES = 4;
const ALLOWED_ACTIVITIES = new Set([
    'idle', 'quiz', 'flashcard', 'speedmatch', 'kanaread', 'game3d', 'adventure', 'convo',
    'bunpou', 'choukai', 'mensetsu', 'blitz', 'timeattack', 'jft'
]);

const DEFAULT_DAILY_QUESTS = {
    q_quiz: false,
    q_adventure: false,
    q_blitz: false,
    q_choukai: false,
    q_bunpou: false,
    q_convo: false,
    bonusClaimed: false
};

function isForbiddenKey(key) {
    return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function createSafeRecord() {
    return Object.create(null);
}

function getTodayDateKey() {
    // Rollover harian jam 07:00 WIB (UTC+7 -> 00:00 UTC)
    return new Date().toISOString().slice(0, 10);
}

function sanitizeText(val, maxLen = 120) {
    return String(val ?? '')
        .replace(/[\u0000-\u001F\u007F]/g, ' ')
        .trim()
        .slice(0, maxLen);
}

function normalizeStudentName(raw) {
    const cleaned = sanitizeText(raw, 60).toUpperCase();
    if (cleaned.length < 2) return null;
    return cleaned;
}

function clampInt(val, min, max, fallback = 0) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

function sanitizeDailyQuests(raw) {
    const out = { ...DEFAULT_DAILY_QUESTS };
    if (!raw || typeof raw !== 'object') return out;
    for (const k of Object.keys(DEFAULT_DAILY_QUESTS)) {
        out[k] = Boolean(raw[k]);
    }
    return out;
}

function sanitizeStamps(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < raw.length && out.length < 32; i++) {
        const s = sanitizeText(raw[i], 32).toLowerCase();
        if (s && /^[a-z0-9_-]+$/.test(s) && !seen.has(s)) {
            seen.add(s);
            out.push(s);
        }
    }
    return out;
}

function evaluateJftBand(totalScore) {
    const s = clampInt(totalScore, 0, 250, 0);
    if (s >= 200) return 'A2.2';
    if (s >= 175) return 'A2.1';
    if (s >= 145) return 'A1';
    return 'GAGAL';
}

function sanitizeJftBest(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    const entry = raw.jft_250 && typeof raw.jft_250 === 'object' ? raw.jft_250 : null;
    if (entry) {
        const bestScore = clampInt(entry.bestScore, 0, 250, 0);
        out.jft_250 = {
            bestScore,
            bestLevel: evaluateJftBand(bestScore),
            maxScore: 250,
            attempts: clampInt(entry.attempts, 0, 100000, 0)
        };
    }
    return out;
}

function sanitizeBabStarMap(raw, allowExtraFields = false) {
    const out = createSafeRecord();
    if (!raw || typeof raw !== 'object') return out;
    const keys = Object.keys(raw).slice(0, 80);
    for (const k of keys) {
        if (isForbiddenKey(k)) continue;
        const safeKey = sanitizeText(k, 24);
        if (!safeKey) continue;
        const item = raw[k];
        if (!item || typeof item !== 'object') continue;
        const clean = {
            stars: clampInt(item.stars, 0, 3, 0),
            bestAcc: clampInt(item.bestAcc, 0, 100, 0)
        };
        if (allowExtraFields) {
            if (typeof item.voiceAcc === 'number') clean.voiceAcc = clampInt(item.voiceAcc, 0, 100, 0);
            if (typeof item.bestVoiceAcc === 'number') clean.bestVoiceAcc = clampInt(item.bestVoiceAcc, 0, 100, 0);
            if (typeof item.lastAcc === 'number') clean.lastAcc = clampInt(item.lastAcc, 0, 100, 0);
            if (typeof item.bestMonsters === 'number') clean.bestMonsters = clampInt(item.bestMonsters, 0, 1000, 0);
            if (typeof item.bestScore === 'number') clean.bestScore = clampInt(item.bestScore, 0, 100000, 0);
        }
        out[safeKey] = clean;
    }
    return JSON.parse(JSON.stringify(out));
}

function sanitizeAdventure(raw) {
    const base = {
        babs: {},
        mastered: {},
        srs: {},
        convoBabs: {},
        mensetsu: {},
        blitzBabs: {},
        timeAttackBabs: {},
        bunpou: {},
        choukai: {}
    };
    if (!raw || typeof raw !== 'object') return base;

    base.babs = sanitizeBabStarMap(raw.babs, false);
    base.convoBabs = sanitizeBabStarMap(raw.convoBabs, true);
    base.mensetsu = sanitizeBabStarMap(raw.mensetsu, false);
    base.blitzBabs = sanitizeBabStarMap(raw.blitzBabs, false);
    base.timeAttackBabs = sanitizeBabStarMap(raw.timeAttackBabs, true);
    base.bunpou = sanitizeBabStarMap(raw.bunpou, true);
    base.choukai = sanitizeBabStarMap(raw.choukai, false);

    if (raw.mastered && typeof raw.mastered === 'object') {
        const mOut = createSafeRecord();
        const bKeys = Object.keys(raw.mastered).slice(0, 60);
        for (const bk of bKeys) {
            if (isForbiddenKey(bk)) continue;
            const safeBk = sanitizeText(bk, 16);
            const arr = raw.mastered[bk];
            if (!safeBk || !Array.isArray(arr)) continue;
            const seen = new Set();
            const cleanArr = [];
            for (let i = 0; i < arr.length && cleanArr.length < 300; i++) {
                const w = sanitizeText(arr[i], 80);
                if (w && !seen.has(w)) {
                    seen.add(w);
                    cleanArr.push(w);
                }
            }
            mOut[safeBk] = cleanArr;
        }
        base.mastered = JSON.parse(JSON.stringify(mOut));
    }

    if (raw.srs && typeof raw.srs === 'object') {
        const sOut = createSafeRecord();
        const sKeys = Object.keys(raw.srs).slice(0, 1200);
        for (const sk of sKeys) {
            if (isForbiddenKey(sk)) continue;
            const safeSk = sanitizeText(sk, 100);
            const rec = raw.srs[sk];
            if (!safeSk || !rec || typeof rec !== 'object') continue;
            sOut[safeSk] = {
                ok: clampInt(rec.ok, 0, 10000, 0),
                fail: clampInt(rec.fail, 0, 10000, 0),
                streak: clampInt(rec.streak, 0, 1000, 0),
                intervalIdx: clampInt(rec.intervalIdx, 0, 10, 0),
                lastVoiceAcc: typeof rec.lastVoiceAcc === 'number' && Number.isFinite(rec.lastVoiceAcc)
                    ? clampInt(rec.lastVoiceAcc, 0, 100, 0)
                    : null,
                nextDue: clampInt(rec.nextDue, 0, Number.MAX_SAFE_INTEGER, 0),
                lastSeen: clampInt(rec.lastSeen, 0, Number.MAX_SAFE_INTEGER, 0)
            };
        }
        base.srs = JSON.parse(JSON.stringify(sOut));
    }

    return base;
}

function sanitizeWordList(arr, maxItems = 300) {
    if (!Array.isArray(arr)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < arr.length && out.length < maxItems; i++) {
        const w = sanitizeText(arr[i], 80);
        if (w && !seen.has(w)) {
            seen.add(w);
            out.push(w);
        }
    }
    return out;
}

function sanitizeFlashcardProgress(raw) {
    const out = { babs: {}, updatedAtMs: 0 };
    if (!raw || typeof raw !== 'object') return out;
    out.updatedAtMs = clampInt(raw.updatedAtMs, 0, Number.MAX_SAFE_INTEGER, 0);
    const rawBabs = raw.babs && typeof raw.babs === 'object' ? raw.babs : {};
    const bOut = createSafeRecord();
    const keys = Object.keys(rawBabs).slice(0, 80);
    for (const bk of keys) {
        if (isForbiddenKey(bk)) continue;
        const safeBk = sanitizeText(bk, 16);
        const item = rawBabs[bk];
        if (!safeBk || !item || typeof item !== 'object') continue;
        const masteredWords = sanitizeWordList(item.masteredWords, 300);
        const masteredSet = new Set(masteredWords);
        const weakWords = sanitizeWordList(item.weakWords, 300).filter((w) => !masteredSet.has(w));
        const orderMode = item.orderMode === 'ordered' || item.orderMode === 'shuffled' ? item.orderMode : 'srs';
        bOut[safeBk] = {
            masteredWords,
            weakWords,
            lastWordJp: sanitizeText(item.lastWordJp, 80),
            lastIndex: clampInt(item.lastIndex, 0, 500, 0),
            direction: item.direction === 'id-jp' ? 'id-jp' : 'jp-id',
            showHiragana: item.showHiragana !== false,
            orderMode,
            updatedAtMs: clampInt(item.updatedAtMs, 0, Number.MAX_SAFE_INTEGER, 0)
        };
    }
    out.babs = JSON.parse(JSON.stringify(bOut));
    return out;
}

function mergeFlashcardProgress(existingFc, incomingFc, preferIncoming = false) {
    const a = sanitizeFlashcardProgress(existingFc);
    const b = sanitizeFlashcardProgress(incomingFc);
    const outBabs = createSafeRecord();
    const allKeys = new Set([...Object.keys(a.babs), ...Object.keys(b.babs)]);

    for (const bk of allKeys) {
        if (isForbiddenKey(bk)) continue;
        const aBab = a.babs[bk];
        const bBab = b.babs[bk];
        if (!aBab) {
            outBabs[bk] = bBab;
        } else if (!bBab) {
            outBabs[bk] = aBab;
        } else if (preferIncoming && bBab.updatedAtMs >= aBab.updatedAtMs) {
            outBabs[bk] = bBab;
        } else {
            const masteredWords = Array.from(new Set([...aBab.masteredWords, ...bBab.masteredWords])).slice(0, 300);
            const masteredSet = new Set(masteredWords);
            const weakWords = Array.from(new Set([...aBab.weakWords, ...bBab.weakWords]))
                .filter((w) => !masteredSet.has(w))
                .slice(0, 300);
            const newer = bBab.updatedAtMs >= aBab.updatedAtMs ? bBab : aBab;
            outBabs[bk] = {
                masteredWords,
                weakWords,
                lastWordJp: newer.lastWordJp || aBab.lastWordJp || bBab.lastWordJp || '',
                lastIndex: newer.lastIndex,
                direction: newer.direction,
                showHiragana: newer.showHiragana,
                orderMode: newer.orderMode,
                updatedAtMs: Math.max(aBab.updatedAtMs || 0, bBab.updatedAtMs || 0)
            };
        }
    }

    return {
        babs: JSON.parse(JSON.stringify(outBabs)),
        updatedAtMs: Math.max(a.updatedAtMs || 0, b.updatedAtMs || 0)
    };
}

function sanitizeSpeedMatchProgress(raw) {
    const out = { bestTimes: {}, bestOverallMs: 0, totalRounds: 0, updatedAtMs: 0 };
    if (!raw || typeof raw !== 'object') return out;
    const rawTimes = raw.bestTimes && typeof raw.bestTimes === 'object' ? raw.bestTimes : {};
    const tOut = createSafeRecord();
    let minOverall = 0;
    const keys = Object.keys(rawTimes).slice(0, 40);
    for (const k of keys) {
        if (isForbiddenKey(k)) continue;
        const safeKey = sanitizeText(k, 24).replace(/[^a-zA-Z0-9_-]/g, '');
        if (!safeKey) continue;
        const val = clampInt(rawTimes[k], 0, 3600000, 0);
        if (val > 0) {
            tOut[safeKey] = val;
            if (minOverall === 0 || val < minOverall) minOverall = val;
        }
    }
    const explicitOverall = clampInt(raw.bestOverallMs, 0, 3600000, 0);
    out.bestTimes = JSON.parse(JSON.stringify(tOut));
    out.bestOverallMs = minOverall > 0 ? (explicitOverall > 0 ? Math.min(minOverall, explicitOverall) : minOverall) : explicitOverall;
    out.totalRounds = clampInt(raw.totalRounds, 0, 1000000, 0);
    out.updatedAtMs = clampInt(raw.updatedAtMs, 0, Number.MAX_SAFE_INTEGER, 0);
    return out;
}

function mergeSpeedMatchProgress(existingSm, incomingSm) {
    const a = sanitizeSpeedMatchProgress(existingSm);
    const b = sanitizeSpeedMatchProgress(incomingSm);
    const bestTimes = { ...a.bestTimes };
    for (const k of Object.keys(b.bestTimes)) {
        if (isForbiddenKey(k)) continue;
        const vB = b.bestTimes[k];
        const vA = bestTimes[k];
        if (vB > 0 && (!vA || vB < vA)) {
            bestTimes[k] = vB;
        }
    }
    let bestOverallMs = 0;
    for (const v of Object.values(bestTimes)) {
        if (v > 0 && (bestOverallMs === 0 || v < bestOverallMs)) bestOverallMs = v;
    }
    return {
        bestTimes,
        bestOverallMs,
        totalRounds: Math.max(a.totalRounds, b.totalRounds),
        updatedAtMs: Math.max(a.updatedAtMs || 0, b.updatedAtMs || 0)
    };
}

function sanitizeStudentRecord(nameKey, raw) {
    const studentName = normalizeStudentName(nameKey || (raw && raw.studentName)) || 'SISWA';
    const today = getTodayDateKey();
    const r = raw && typeof raw === 'object' ? raw : {};
    const dailyDate = sanitizeText(r.dailyDate, 16);
    const sameDay = dailyDate === today;

    return {
        studentName,
        xp: clampInt(r.xp, 0, 10000000, 0),
        sessions: clampInt(r.sessions, 0, 1000000, 0),
        streakDays: clampInt(r.streakDays, 0, 36500, 0),
        lastActiveDate: sanitizeText(r.lastActiveDate, 16),
        tickets: clampInt(r.tickets, 0, 10000, 1),
        stamps: sanitizeStamps(r.stamps),
        dailyDate: dailyDate || today,
        dailyQuests: sameDay ? sanitizeDailyQuests(r.dailyQuests) : { ...DEFAULT_DAILY_QUESTS },
        jftBest: sanitizeJftBest(r.jftBest),
        adventure: sanitizeAdventure(r.adventure),
        flashcard: sanitizeFlashcardProgress(r.flashcard),
        speedMatch: sanitizeSpeedMatchProgress(r.speedMatch),
        bestAccuracyPct: typeof r.bestAccuracyPct === 'number' && Number.isFinite(r.bestAccuracyPct) ? clampInt(r.bestAccuracyPct, -1, 100, -1) : -1,
        bestExamLabel: sanitizeText(r.bestExamLabel, 100),
        deviceType: sanitizeText(r.deviceType, 64),
        updatedAtMs: clampInt(r.updatedAtMs, 0, Number.MAX_SAFE_INTEGER, Date.now())
    };
}

function mergeBabStarMaps(existingMap, incomingMap) {
    const out = { ...(existingMap || {}) };
    if (!incomingMap || typeof incomingMap !== 'object') return out;
    for (const k of Object.keys(incomingMap)) {
        if (isForbiddenKey(k)) continue;
        const inc = incomingMap[k];
        if (!inc || typeof inc !== 'object') continue;
        const prev = out[k];
        if (!prev) {
            out[k] = { ...inc };
        } else {
            const merged = {
                stars: Math.max(prev.stars || 0, inc.stars || 0),
                bestAcc: Math.max(prev.bestAcc || 0, inc.bestAcc || 0)
            };
            if (typeof prev.bestVoiceAcc === 'number' || typeof inc.bestVoiceAcc === 'number') {
                merged.bestVoiceAcc = Math.max(prev.bestVoiceAcc || 0, inc.bestVoiceAcc || 0);
            }
            if (typeof inc.voiceAcc === 'number') merged.voiceAcc = inc.voiceAcc;
            else if (typeof prev.voiceAcc === 'number') merged.voiceAcc = prev.voiceAcc;
            if (typeof inc.lastAcc === 'number') merged.lastAcc = inc.lastAcc;
            else if (typeof prev.lastAcc === 'number') merged.lastAcc = prev.lastAcc;
            if (typeof prev.bestMonsters === 'number' || typeof inc.bestMonsters === 'number') {
                merged.bestMonsters = Math.max(prev.bestMonsters || 0, inc.bestMonsters || 0);
            }
            if (typeof prev.bestScore === 'number' || typeof inc.bestScore === 'number') {
                merged.bestScore = Math.max(prev.bestScore || 0, inc.bestScore || 0);
            }
            out[k] = merged;
        }
    }
    return out;
}

function mergeAdventure(existingAdv, incomingAdv) {
    const a = sanitizeAdventure(existingAdv);
    const b = sanitizeAdventure(incomingAdv);
    const merged = {
        babs: mergeBabStarMaps(a.babs, b.babs),
        convoBabs: mergeBabStarMaps(a.convoBabs, b.convoBabs),
        mensetsu: mergeBabStarMaps(a.mensetsu, b.mensetsu),
        blitzBabs: mergeBabStarMaps(a.blitzBabs, b.blitzBabs),
        timeAttackBabs: mergeBabStarMaps(a.timeAttackBabs, b.timeAttackBabs),
        bunpou: mergeBabStarMaps(a.bunpou, b.bunpou),
        choukai: mergeBabStarMaps(a.choukai, b.choukai),
        mastered: { ...a.mastered },
        srs: { ...a.srs }
    };

    for (const bk of Object.keys(b.mastered)) {
        if (isForbiddenKey(bk)) continue;
        const set = new Set(merged.mastered[bk] || []);
        for (const word of b.mastered[bk]) set.add(word);
        merged.mastered[bk] = Array.from(set).slice(0, 300);
    }

    for (const sk of Object.keys(b.srs)) {
        if (isForbiddenKey(sk)) continue;
        const prev = merged.srs[sk];
        const inc = b.srs[sk];
        if (!prev || (inc.lastSeen || 0) >= (prev.lastSeen || 0)) {
            merged.srs[sk] = inc;
        }
    }

    return merged;
}

function mergeStudentRecords(existing, incoming, options = {}) {
    const preferIncomingTickets = Boolean(options.preferIncomingTickets);
    const preferIncomingFlashcard = Boolean(options.preferIncomingFlashcard);
    const a = existing ? sanitizeStudentRecord(existing.studentName, existing) : null;
    const b = incoming ? sanitizeStudentRecord((a && a.studentName) || incoming.studentName, incoming) : null;
    if (!a) return b;
    if (!b) return a;

    const today = getTodayDateKey();
    const stampSet = new Set([...a.stamps, ...b.stamps]);

    const aJft = a.jftBest.jft_250;
    const bJft = b.jftBest.jft_250;
    const jftBest = {};
    if (aJft || bJft) {
        const bestScore = Math.max(aJft ? aJft.bestScore : 0, bJft ? bJft.bestScore : 0);
        jftBest.jft_250 = {
            bestScore,
            bestLevel: evaluateJftBand(bestScore),
            maxScore: 250,
            attempts: Math.max(aJft ? aJft.attempts : 0, bJft ? bJft.attempts : 0)
        };
    }

    const dailyQuests = { ...DEFAULT_DAILY_QUESTS };
    const aQuests = a.dailyDate === today ? a.dailyQuests : DEFAULT_DAILY_QUESTS;
    const bQuests = b.dailyDate === today ? b.dailyQuests : DEFAULT_DAILY_QUESTS;
    for (const k of Object.keys(DEFAULT_DAILY_QUESTS)) {
        dailyQuests[k] = Boolean(aQuests[k] || bQuests[k]);
    }

    let streakDays = Math.max(a.streakDays, b.streakDays);
    let lastActiveDate = a.lastActiveDate >= b.lastActiveDate ? a.lastActiveDate : b.lastActiveDate;
    if (b.lastActiveDate > a.lastActiveDate) streakDays = b.streakDays;

    const aBest = typeof a.bestAccuracyPct === 'number' ? a.bestAccuracyPct : -1;
    const bBest = typeof b.bestAccuracyPct === 'number' ? b.bestAccuracyPct : -1;
    const bestAccuracyPct = Math.max(aBest, bBest);
    const bestExamLabel = bBest >= aBest ? (b.bestExamLabel || a.bestExamLabel || '') : (a.bestExamLabel || b.bestExamLabel || '');

    return {
        studentName: a.studentName,
        xp: Math.max(a.xp, b.xp),
        sessions: Math.max(a.sessions, b.sessions),
        streakDays,
        lastActiveDate,
        tickets: preferIncomingTickets ? b.tickets : Math.max(a.tickets, b.tickets),
        stamps: Array.from(stampSet).slice(0, 32),
        dailyDate: today,
        dailyQuests,
        jftBest,
        adventure: mergeAdventure(a.adventure, b.adventure),
        flashcard: mergeFlashcardProgress(a.flashcard, b.flashcard, preferIncomingFlashcard),
        speedMatch: mergeSpeedMatchProgress(a.speedMatch, b.speedMatch),
        bestAccuracyPct,
        bestExamLabel,
        deviceType: b.deviceType || a.deviceType || '',
        updatedAtMs: Math.max(a.updatedAtMs || 0, b.updatedAtMs || 0, Date.now())
    };
}

function sanitizeResultRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const studentName = normalizeStudentName(raw.studentName);
    if (!studentName) return null;
    const rawId = sanitizeText(raw.id, 80).replace(/[^a-zA-Z0-9_-]/g, '');
    const id = rawId.length >= 3 ? rawId : `res_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const mode = sanitizeText(raw.mode, 32).toLowerCase() || 'quiz';
    const voiceAccPct = typeof raw.voiceAccPct === 'number' && Number.isFinite(raw.voiceAccPct) && raw.voiceAccPct >= 0
        ? clampInt(raw.voiceAccPct, 0, 100, -1)
        : -1;

    return {
        id,
        studentName,
        mode,
        modeLabel: sanitizeText(raw.modeLabel || mode, 48),
        targetLabel: sanitizeText(raw.targetLabel || 'Latihan', 80),
        bab: clampInt(raw.bab, 0, 200, 0),
        score: clampInt(raw.score, 0, 100000, 0),
        maxScore: clampInt(raw.maxScore, 0, 100000, 0),
        accuracyPct: clampInt(raw.accuracyPct, 0, 100, 0),
        voiceAccPct,
        stars: clampInt(raw.stars, 0, 3, 0),
        detailsSummary: sanitizeText(raw.detailsSummary, 240),
        deviceType: sanitizeText(raw.deviceType, 64),
        createdAtMs: clampInt(raw.createdAtMs, 1000000000000, Number.MAX_SAFE_INTEGER, Date.now())
    };
}

function sanitizeCustomBabs(raw) {
    const out = {
        vocabBabs: {},
        convoBabs: {},
        storyBabs: {},
        updatedAtMs: 0
    };
    if (!raw || typeof raw !== 'object') return out;

    if (raw.vocabBabs && typeof raw.vocabBabs === 'object') {
        const vOut = createSafeRecord();
        const keys = Object.keys(raw.vocabBabs).slice(0, 60);
        for (const k of keys) {
            if (isForbiddenKey(k)) continue;
            const babNum = clampInt(k, 1, 200, 0);
            const arr = raw.vocabBabs[k];
            if (!babNum || !Array.isArray(arr)) continue;
            const cleanArr = [];
            for (let i = 0; i < arr.length && cleanArr.length < 300; i++) {
                const v = arr[i];
                if (!v || typeof v !== 'object') continue;
                const jp = sanitizeText(v.jp || v.hira, 120);
                const arti = sanitizeText(v.arti, 200);
                if (!jp || !arti) continue;
                cleanArr.push({
                    bab: babNum,
                    jp,
                    kanji: sanitizeText(v.kanji, 120),
                    arti
                });
            }
            if (cleanArr.length > 0) vOut[String(babNum)] = cleanArr;
        }
        out.vocabBabs = JSON.parse(JSON.stringify(vOut));
    }

    if (raw.convoBabs && typeof raw.convoBabs === 'object') {
        const cOut = createSafeRecord();
        const keys = Object.keys(raw.convoBabs).slice(0, 60);
        for (const k of keys) {
            if (isForbiddenKey(k)) continue;
            const babNum = clampInt(k, 1, 200, 0);
            const arr = raw.convoBabs[k];
            if (!babNum || !Array.isArray(arr)) continue;
            const cleanArr = [];
            for (let i = 0; i < arr.length && cleanArr.length < 60; i++) {
                const c = arr[i];
                if (!c || typeof c !== 'object') continue;
                const tanyaJp = sanitizeText(c.tanya_jp, 240);
                const jawabJp = sanitizeText(c.jawab_jp, 240);
                if (!tanyaJp || !jawabJp) continue;
                cleanArr.push({
                    bab: babNum,
                    situasi: sanitizeText(c.situasi || `Bab ${babNum}`, 120),
                    tanya_jp: tanyaJp,
                    tanya_romaji: sanitizeText(c.tanya_romaji, 240),
                    tanya_id: sanitizeText(c.tanya_id, 240),
                    jawab_jp: jawabJp,
                    jawab_romaji: sanitizeText(c.jawab_romaji, 240),
                    jawab_id: sanitizeText(c.jawab_id, 240)
                });
            }
            if (cleanArr.length > 0) cOut[String(babNum)] = cleanArr;
        }
        out.convoBabs = JSON.parse(JSON.stringify(cOut));
    }

    if (raw.storyBabs && typeof raw.storyBabs === 'object') {
        const sOut = createSafeRecord();
        const keys = Object.keys(raw.storyBabs).slice(0, 60);
        for (const k of keys) {
            if (isForbiddenKey(k)) continue;
            const babNum = clampInt(k, 1, 200, 0);
            const st = raw.storyBabs[k];
            if (!babNum || !st || typeof st !== 'object' || !Array.isArray(st.paragraf)) continue;
            const paras = [];
            for (let p = 0; p < st.paragraf.length && paras.length < 4; p++) {
                const rp = st.paragraf[p];
                if (!rp || typeof rp !== 'object') continue;
                const kanji = sanitizeText(rp.kanji || rp.jp, 400);
                const hira = sanitizeText(rp.hira || rp.jp || rp.kanji, 400);
                if (!kanji && !hira) continue;
                paras.push({
                    kanji: kanji || hira,
                    hira: hira || kanji,
                    arti: sanitizeText(rp.arti, 400)
                });
            }
            const tanya = sanitizeText(st.tanya, 240);
            const pilihan = Array.isArray(st.pilihan)
                ? st.pilihan.slice(0, 4).map((x) => sanitizeText(x, 160)).filter(Boolean)
                : [];
            if (paras.length > 0 && tanya && pilihan.length >= 2) {
                sOut[String(babNum)] = {
                    bab: babNum,
                    judul: sanitizeText(st.judul || `Cerita Bab ${babNum}`, 120),
                    paragraf: paras,
                    tanya,
                    pilihan
                };
            }
        }
        out.storyBabs = JSON.parse(JSON.stringify(sOut));
    }

    out.updatedAtMs = clampInt(raw.updatedAtMs, 0, Number.MAX_SAFE_INTEGER, 0);
    return out;
}

function normalizeDatabase(raw) {
    const db = {
        version: 1,
        updatedAtMs: clampInt(raw && raw.updatedAtMs, 0, Number.MAX_SAFE_INTEGER, Date.now()),
        students: {},
        results: [],
        customBabs: sanitizeCustomBabs(raw && raw.customBabs)
    };

    if (raw && raw.students && typeof raw.students === 'object') {
        const sMap = createSafeRecord();
        const keys = Object.keys(raw.students).slice(0, MAX_STUDENTS);
        for (const k of keys) {
            if (isForbiddenKey(k)) continue;
            const norm = normalizeStudentName(k);
            if (!norm) continue;
            sMap[norm] = sanitizeStudentRecord(norm, raw.students[k]);
        }
        db.students = JSON.parse(JSON.stringify(sMap));
    }

    if (raw && Array.isArray(raw.results)) {
        const seenIds = new Set();
        const cleanResults = [];
        for (let i = 0; i < raw.results.length && cleanResults.length < MAX_RESULTS; i++) {
            const rec = sanitizeResultRecord(raw.results[i]);
            if (rec && !seenIds.has(rec.id)) {
                seenIds.add(rec.id);
                cleanResults.push(rec);
            }
        }
        cleanResults.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        db.results = cleanResults;
    }

    return db;
}

function getGitHubSettings() {
    const token = String(process.env.GITHUB_TOKEN || '').trim();
    const repo = String(process.env.GITHUB_REPO || '').trim();
    const branch = String(process.env.GITHUB_BRANCH || 'main').trim() || 'main';
    const rawPath = String(process.env.GITHUB_DATA_PATH || 'data/shared-db.json').trim() || 'data/shared-db.json';
    const cleanPath = rawPath.replace(/^\/+/, '');

    const validRepo = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo);
    const validBranch = /^[a-zA-Z0-9._/-]+$/.test(branch) && !branch.includes('..');
    const validPath = Boolean(cleanPath) && !cleanPath.includes('..') && !cleanPath.startsWith('.');

    if (!token || !validRepo || !validBranch || !validPath) {
        return null;
    }
    const [owner, repoName] = repo.split('/');
    return {
        token,
        owner,
        repo: repoName,
        branch,
        filePath: cleanPath
    };
}

function buildGitHubContentsUrl(cfg, includeRef = false) {
    const encodedPath = cfg.filePath.split('/').map((seg) => encodeURIComponent(seg)).join('/');
    const base = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encodedPath}`;
    return includeRef ? `${base}?ref=${encodeURIComponent(cfg.branch)}` : base;
}

function createSharedStorage(options = {}) {
    const localDbFile = path.resolve(options.localDbFile || LOCAL_DB_FILE);
    const localDbDir = path.dirname(localDbFile);
    if (!localDbFile.startsWith(localDbDir + path.sep) && localDbFile !== path.join(localDbDir, path.basename(localDbFile))) {
        throw new Error('Invalid local database path');
    }

    const fetchImpl = options.fetchImpl || globalThis.fetch;
    const getConfigFn = options.getConfigFn || getGitHubSettings;

    let cachedDb = null;
    let cachedAtMs = 0;
    let cachedSha = null;
    let writeQueue = Promise.resolve();

    async function readLocalDb() {
        try {
            const rawText = await fs.readFile(localDbFile, 'utf8');
            return normalizeDatabase(JSON.parse(rawText));
        } catch (err) {
            if (err && err.code === 'ENOENT') {
                return normalizeDatabase({});
            }
            return normalizeDatabase({});
        }
    }

    async function writeLocalDb(db) {
        await fs.mkdir(localDbDir, { recursive: true });
        const tmpFile = path.resolve(localDbDir, `${path.basename(localDbFile)}.${process.pid}.tmp`);
        await fs.writeFile(tmpFile, JSON.stringify(db, null, 2), 'utf8');
        await fs.rename(tmpFile, localDbFile);
    }

    async function readFromGitHub(cfg) {
        const res = await fetchImpl(buildGitHubContentsUrl(cfg, true), {
            method: 'GET',
            headers: {
                'Accept': 'application/vnd.github+json',
                'Authorization': `Bearer ${cfg.token}`,
                'X-GitHub-Api-Version': '2022-11-28',
                'User-Agent': 'NihongoLearn-SharedDB'
            }
        });

        if (res.status === 404) {
            const localSeed = await readLocalDb();
            return { db: localSeed, sha: null, missingRemote: true };
        }
        if (!res.ok) {
            throw new Error(`GitHub read status ${res.status}`);
        }

        const payload = await res.json();
        const sha = typeof payload.sha === 'string' ? payload.sha : null;
        let parsed = {};
        if (typeof payload.content === 'string' && payload.content.length > 0) {
            const rawJson = Buffer.from(payload.content.replace(/\s+/g, ''), 'base64').toString('utf8');
            parsed = rawJson.trim() ? JSON.parse(rawJson) : {};
        } else if (typeof payload.download_url === 'string' && payload.download_url) {
            const dlRes = await fetchImpl(payload.download_url, {
                headers: {
                    'Authorization': `Bearer ${cfg.token}`,
                    'User-Agent': 'NihongoLearn-SharedDB'
                }
            });
            if (dlRes.ok) {
                parsed = await dlRes.json();
            }
        }
        return { db: normalizeDatabase(parsed), sha, missingRemote: false };
    }

    async function writeToGitHub(cfg, db, sha) {
        const encoded = Buffer.from(JSON.stringify(db, null, 2), 'utf8').toString('base64');
        const body = {
            message: 'Sync shared learning data',
            content: encoded,
            branch: cfg.branch
        };
        if (sha) body.sha = sha;

        const res = await fetchImpl(buildGitHubContentsUrl(cfg, false), {
            method: 'PUT',
            headers: {
                'Accept': 'application/vnd.github+json',
                'Authorization': `Bearer ${cfg.token}`,
                'Content-Type': 'application/json',
                'X-GitHub-Api-Version': '2022-11-28',
                'User-Agent': 'NihongoLearn-SharedDB'
            },
            body: JSON.stringify(body)
        });

        if (res.status === 409 || res.status === 422) {
            const conflictErr = new Error('GitHub SHA conflict');
            conflictErr.isConflict = true;
            throw conflictErr;
        }
        if (!res.ok) {
            throw new Error(`GitHub write status ${res.status}`);
        }

        const data = await res.json();
        return data && data.content && typeof data.content.sha === 'string' ? data.content.sha : null;
    }

    async function getDb(forceRefresh = false) {
        const now = Date.now();
        if (!forceRefresh && cachedDb && (now - cachedAtMs) < CACHE_TTL_MS) {
            return cachedDb;
        }

        const cfg = getConfigFn();
        if (!cfg) {
            const local = await readLocalDb();
            cachedDb = local;
            cachedAtMs = Date.now();
            return local;
        }

        try {
            const { db, sha } = await readFromGitHub(cfg);
            cachedDb = db;
            cachedSha = sha;
            cachedAtMs = Date.now();
            await writeLocalDb(db).catch(() => {});
            return db;
        } catch (_err) {
            if (cachedDb) return cachedDb;
            return await readLocalDb();
        }
    }

    function mutateDb(mutatorFn) {
        const run = async () => {
            const cfg = getConfigFn();
            if (!cfg) {
                const current = await readLocalDb();
                const working = normalizeDatabase(structuredClone(current));
                const extra = await mutatorFn(working);
                working.updatedAtMs = Date.now();
                const finalDb = normalizeDatabase(working);
                await writeLocalDb(finalDb);
                cachedDb = finalDb;
                cachedAtMs = Date.now();
                return { db: finalDb, extra };
            }

            let lastErr = null;
            for (let attempt = 0; attempt < MAX_GITHUB_RETRIES; attempt++) {
                try {
                    const { db: remoteDb, sha } = await readFromGitHub(cfg);
                    const working = normalizeDatabase(structuredClone(remoteDb));
                    const extra = await mutatorFn(working);
                    working.updatedAtMs = Date.now();
                    const finalDb = normalizeDatabase(working);
                    const nextSha = await writeToGitHub(cfg, finalDb, sha);
                    cachedDb = finalDb;
                    cachedSha = nextSha;
                    cachedAtMs = Date.now();
                    await writeLocalDb(finalDb).catch(() => {});
                    return { db: finalDb, extra };
                } catch (err) {
                    lastErr = err;
                    if (err && err.isConflict) {
                        cachedSha = null;
                        continue;
                    }
                    throw err;
                }
            }
            throw lastErr || new Error('Database conflict retry exhausted');
        };

        const queued = writeQueue.then(run, run);
        writeQueue = queued.then(() => {}, () => {});
        return queued;
    }

    return {
        getDb,
        mutateDb,
        hasGitHub: () => Boolean(getConfigFn())
    };
}

function sanitizePresencePayload(raw, fallbackName = null) {
    if (!raw || typeof raw !== 'object') return null;
    const studentName = normalizeStudentName(raw.studentName || fallbackName);
    if (!studentName) return null;
    const rawAct = sanitizeText(raw.activity, 24).toLowerCase();
    const activity = ALLOWED_ACTIVITIES.has(rawAct) ? rawAct : 'idle';
    const activityLabel = sanitizeText(raw.activityLabel || (activity === 'idle' ? 'Di Beranda' : activity), 80);
    const progressText = sanitizeText(raw.progressText, 48);
    const deviceType = sanitizeText(raw.deviceType, 64);
    const role = raw.role === 'admin' ? 'admin' : 'siswa';
    const bestAccuracyPct = typeof raw.bestAccuracyPct === 'number' && Number.isFinite(raw.bestAccuracyPct)
        ? clampInt(raw.bestAccuracyPct, -1, 100, -1)
        : -1;
    const bestExamLabel = sanitizeText(raw.bestExamLabel, 100);
    const jftBestScore = clampInt(raw.jftBestScore, 0, 250, 0);
    const xp = clampInt(raw.xp, 0, 10000000, 0);
    const now = Date.now();
    return {
        studentName,
        role,
        activity,
        activityLabel,
        progressText,
        deviceType,
        bestAccuracyPct,
        bestExamLabel,
        jftBestScore,
        xp,
        updatedAtMs: now
    };
}

function createApp(storageOptions = {}) {
    const app = express();
    app.disable('x-powered-by');

    const httpServer = http.createServer(app);
    const wss = new WebSocketServer({
        server: httpServer,
        path: '/ws',
        maxPayload: 8192
    });

    const storage = createSharedStorage(storageOptions);
    const activePresenceMap = new Map();

    function getActiveUsersList() {
        const byStudent = new Map();
        const now = Date.now();
        for (const [name, p] of activePresenceMap.entries()) {
            if (now - (p.updatedAtMs || 0) < 90000) {
                byStudent.set(name, p);
            } else {
                activePresenceMap.delete(name);
            }
        }
        for (const client of wss.clients) {
            if (client.readyState !== 1 || !client.presence) continue;
            const p = client.presence;
            activePresenceMap.set(p.studentName, p);
            const prev = byStudent.get(p.studentName);
            if (!prev) {
                byStudent.set(p.studentName, p);
            } else {
                const prevActive = prev.activity !== 'idle';
                const nextActive = p.activity !== 'idle';
                if ((nextActive && !prevActive) || (nextActive === prevActive && p.updatedAtMs >= prev.updatedAtMs)) {
                    byStudent.set(p.studentName, p);
                }
            }
        }
        return Array.from(byStudent.values()).sort((a, b) => {
            const aStudent = a.role !== 'admin' && a.studentName !== 'ADMIN' ? 1 : 0;
            const bStudent = b.role !== 'admin' && b.studentName !== 'ADMIN' ? 1 : 0;
            if (aStudent !== bStudent) return bStudent - aStudent;
            const aWorking = a.activity !== 'idle' ? 1 : 0;
            const bWorking = b.activity !== 'idle' ? 1 : 0;
            if (aWorking !== bWorking) return bWorking - aWorking;
            return (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
        });
    }

    function broadcastWsJson(payload) {
        const msg = JSON.stringify(payload);
        for (const client of wss.clients) {
            if (client.readyState === 1) {
                try {
                    client.send(msg);
                } catch (_e) {}
            }
        }
    }

    function broadcastPresence() {
        broadcastWsJson({
            type: 'presence:list',
            users: getActiveUsersList(),
            serverTimeMs: Date.now()
        });
    }

    wss.on('connection', (ws) => {
        ws.isAlive = true;
        ws.presence = null;

        try {
            ws.send(JSON.stringify({
                type: 'presence:init',
                users: getActiveUsersList(),
                serverTimeMs: Date.now()
            }));
        } catch (_e) {}

        ws.on('pong', () => {
            ws.isAlive = true;
            if (ws.presence) {
                ws.presence.updatedAtMs = Date.now();
                activePresenceMap.set(ws.presence.studentName, ws.presence);
            }
        });

        ws.on('message', (rawBuf) => {
            let msg = null;
            try {
                msg = JSON.parse(String(rawBuf || ''));
            } catch (_e) {
                return;
            }
            if (!msg || typeof msg !== 'object') return;
            const kind = String(msg.type || '');

            if (kind === 'presence:leave') {
                if (ws.presence) {
                    activePresenceMap.delete(ws.presence.studentName);
                    ws.presence = null;
                    broadcastPresence();
                }
                return;
            }

            if (kind === 'presence:join' || kind === 'presence:update') {
                const prevName = ws.presence ? ws.presence.studentName : null;
                const clean = sanitizePresencePayload(msg, prevName);
                if (!clean) return;
                const prevStarted = ws.presence && ws.presence.activity === clean.activity && ws.presence.activityLabel === clean.activityLabel
                    ? ws.presence.startedAtMs
                    : clean.updatedAtMs;
                ws.presence = {
                    ...clean,
                    startedAtMs: prevStarted
                };
                activePresenceMap.set(clean.studentName, ws.presence);
                broadcastPresence();
            }
        });

        ws.on('close', () => {
            if (ws.presence) {
                ws.presence = null;
                broadcastPresence();
            }
        });

        ws.on('error', () => {
            if (ws.presence) {
                ws.presence = null;
                broadcastPresence();
            }
        });
    });

    const heartbeatTimer = setInterval(() => {
        let removed = false;
        for (const ws of wss.clients) {
            if (ws.isAlive === false) {
                if (ws.presence) removed = true;
                ws.terminate();
                continue;
            }
            ws.isAlive = false;
            try {
                ws.ping();
            } catch (_e) {}
        }
        if (removed) broadcastPresence();
    }, 25000);
    if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();

    httpServer.on('close', () => {
        clearInterval(heartbeatTimer);
    });

    app.use((req, res, next) => {
        const reqPath = String(req.path || '').toLowerCase();
        if (
            reqPath === '/server.js' ||
            reqPath === '/package.json' ||
            reqPath === '/package-lock.json' ||
            reqPath === '/.env' ||
            reqPath === '/.env.example' ||
            reqPath.startsWith('/data/') ||
            reqPath === '/data' ||
            reqPath.startsWith('/.git')
        ) {
            return res.status(404).end();
        }
        next();
    });

    app.use(express.json({ limit: '1mb' }));

    app.use((err, _req, res, next) => {
        if (err && err.type === 'entity.parse.failed') {
            return res.status(400).json({ ok: false, error: 'Format JSON tidak valid.' });
        }
        if (err && err.type === 'entity.too.large') {
            return res.status(413).json({ ok: false, error: 'Ukuran data melebihi batas.' });
        }
        next(err);
    });

    app.post('/api/presence', (req, res) => {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        if (body.leave === true) {
            const leaveName = normalizeStudentName(body.studentName);
            if (leaveName) {
                activePresenceMap.delete(leaveName);
                broadcastPresence();
            }
            return res.json({
                ok: true,
                users: getActiveUsersList(),
                serverTimeMs: Date.now()
            });
        }
        const clean = sanitizePresencePayload(body);
        if (clean) {
            activePresenceMap.set(clean.studentName, clean);
            broadcastPresence();
        }
        return res.json({
            ok: true,
            users: getActiveUsersList(),
            serverTimeMs: Date.now()
        });
    });

    app.get('/api/presence', (_req, res) => {
        return res.json({
            ok: true,
            users: getActiveUsersList(),
            serverTimeMs: Date.now()
        });
    });

    app.get('/api/shared-db', async (req, res) => {
        try {
            const force = req.query.refresh === '1';
            const db = await storage.getDb(force);
            return res.json({
                ok: true,
                backend: storage.hasGitHub() ? 'github' : 'server',
                updatedAtMs: db.updatedAtMs,
                students: db.students,
                results: db.results,
                customBabs: db.customBabs
            });
        } catch (_err) {
            return res.status(503).json({ ok: false, error: 'Gagal memuat data bersama.' });
        }
    });

    app.post('/api/student/login', async (req, res) => {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const studentName = normalizeStudentName(body.studentName);
        if (!studentName) {
            return res.status(400).json({ ok: false, error: 'Nama siswa minimal 2 huruf.' });
        }

        try {
            const { db, extra } = await storage.mutateDb((draft) => {
                const existing = draft.students[studentName] || null;
                const seed = sanitizeStudentRecord(studentName, {
                    studentName,
                    ...(body.motivation && typeof body.motivation === 'object' ? body.motivation : {}),
                    jftBest: body.jftBest,
                    adventure: body.adventure,
                    flashcard: body.flashcard,
                    speedMatch: body.speedMatch,
                    deviceType: body.deviceType
                });
                draft.students[studentName] = existing
                    ? mergeStudentRecords(existing, seed)
                    : seed;

                let restoredCount = 0;
                if (Array.isArray(body.cachedResults) && body.cachedResults.length > 0) {
                    const existingIds = new Set(draft.results.map((r) => r && r.id).filter(Boolean));
                    const additions = [];
                    const maxAccept = Math.min(body.cachedResults.length, 100);
                    for (let i = 0; i < maxAccept; i++) {
                        const rawItem = body.cachedResults[i];
                        if (!rawItem || typeof rawItem !== 'object') continue;
                        const itemOwner = normalizeStudentName(rawItem.studentName);
                        if (itemOwner && itemOwner !== studentName) continue;
                        const clean = sanitizeResultRecord({
                            ...rawItem,
                            studentName
                        });
                        if (clean && !existingIds.has(clean.id)) {
                            existingIds.add(clean.id);
                            additions.push(clean);
                        }
                    }
                    if (additions.length > 0) {
                        restoredCount = additions.length;
                        const combined = [...additions, ...draft.results];
                        combined.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
                        draft.results = combined.slice(0, MAX_RESULTS);
                    }
                }
                return { restoredCount };
            });

            if (extra && extra.restoredCount > 0) {
                broadcastWsJson({ type: 'db:updated', updatedAtMs: db.updatedAtMs });
            }

            return res.json({
                ok: true,
                backend: storage.hasGitHub() ? 'github' : 'server',
                updatedAtMs: db.updatedAtMs,
                student: db.students[studentName],
                students: db.students,
                results: db.results,
                customBabs: db.customBabs
            });
        } catch (_err) {
            return res.status(503).json({ ok: false, error: 'Gagal menyinkronkan akun siswa.' });
        }
    });

    app.post('/api/session', async (req, res) => {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const studentName = normalizeStudentName(body.studentName || (body.record && body.record.studentName));
        if (!studentName) {
            return res.status(400).json({ ok: false, error: 'Nama siswa tidak valid.' });
        }

        const record = sanitizeResultRecord({
            ...(body.record && typeof body.record === 'object' ? body.record : {}),
            studentName
        });
        if (!record) {
            return res.status(400).json({ ok: false, error: 'Data hasil latihan tidak valid.' });
        }

        try {
            const { db } = await storage.mutateDb((draft) => {
                const deduped = draft.results.filter((r) => r.id !== record.id);
                deduped.unshift(record);
                deduped.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
                draft.results = deduped.slice(0, MAX_RESULTS);

                const existingStudent = draft.students[studentName] || null;
                let incomingJftBest = body.jftBest;
                if (record.mode === 'jft' && (!incomingJftBest || !incomingJftBest.jft_250)) {
                    const prevAttempts = (existingStudent && existingStudent.jftBest && existingStudent.jftBest.jft_250 && existingStudent.jftBest.jft_250.attempts) || 0;
                    const clampedScore = Math.min(250, record.score);
                    incomingJftBest = {
                        jft_250: {
                            bestScore: clampedScore,
                            bestLevel: evaluateJftBand(clampedScore),
                            maxScore: 250,
                            attempts: prevAttempts + 1
                        }
                    };
                }
                const incomingStudent = sanitizeStudentRecord(studentName, {
                    studentName,
                    ...(body.motivation && typeof body.motivation === 'object' ? body.motivation : {}),
                    jftBest: incomingJftBest,
                    adventure: body.adventure,
                    flashcard: body.flashcard,
                    speedMatch: body.speedMatch,
                    deviceType: body.deviceType || record.deviceType
                });
                draft.students[studentName] = existingStudent
                    ? mergeStudentRecords(existingStudent, incomingStudent, {
                        preferIncomingFlashcard: Boolean(body.preferIncomingFlashcard)
                    })
                    : incomingStudent;
            });

            broadcastWsJson({ type: 'db:updated', updatedAtMs: db.updatedAtMs });
            return res.json({
                ok: true,
                updatedAtMs: db.updatedAtMs,
                student: db.students[studentName],
                students: db.students,
                results: db.results
            });
        } catch (_err) {
            return res.status(503).json({ ok: false, error: 'Gagal menyimpan skor ke server.' });
        }
    });

    app.post('/api/student/sync', async (req, res) => {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const studentName = normalizeStudentName(body.studentName);
        if (!studentName) {
            return res.status(400).json({ ok: false, error: 'Nama siswa tidak valid.' });
        }

        try {
            const { db } = await storage.mutateDb((draft) => {
                const existingStudent = draft.students[studentName] || null;
                const incomingStudent = sanitizeStudentRecord(studentName, {
                    studentName,
                    ...(body.motivation && typeof body.motivation === 'object' ? body.motivation : {}),
                    jftBest: body.jftBest,
                    adventure: body.adventure,
                    flashcard: body.flashcard,
                    speedMatch: body.speedMatch,
                    deviceType: body.deviceType
                });
                draft.students[studentName] = existingStudent
                    ? mergeStudentRecords(existingStudent, incomingStudent, {
                        preferIncomingTickets: Boolean(body.preferIncomingTickets),
                        preferIncomingFlashcard: Boolean(body.preferIncomingFlashcard)
                    })
                    : incomingStudent;
            });

            broadcastWsJson({ type: 'db:updated', updatedAtMs: db.updatedAtMs });
            return res.json({
                ok: true,
                updatedAtMs: db.updatedAtMs,
                student: db.students[studentName],
                students: db.students
            });
        } catch (_err) {
            return res.status(503).json({ ok: false, error: 'Gagal menyimpan progres siswa.' });
        }
    });

    app.post('/api/custom-babs', async (req, res) => {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const studentName = normalizeStudentName(body.studentName);
        if (!studentName || body.isAdmin !== true) {
            return res.status(403).json({ ok: false, error: 'Akses admin diperlukan.' });
        }

        try {
            const { db } = await storage.mutateDb((draft) => {
                if (body.reset === true) {
                    draft.customBabs = {
                        vocabBabs: {},
                        convoBabs: {},
                        storyBabs: {},
                        updatedAtMs: Date.now()
                    };
                } else {
                    const sanitized = sanitizeCustomBabs(body.customBabs);
                    sanitized.updatedAtMs = Date.now();
                    draft.customBabs = sanitized;
                }
            });

            broadcastWsJson({ type: 'db:updated', updatedAtMs: db.updatedAtMs });
            return res.json({
                ok: true,
                updatedAtMs: db.updatedAtMs,
                customBabs: db.customBabs
            });
        } catch (_err) {
            return res.status(503).json({ ok: false, error: 'Gagal menyimpan data Bab bersama.' });
        }
    });

    app.delete('/api/results/:id', async (req, res) => {
        const targetId = sanitizeText(req.params.id, 80);
        if (!/^[a-zA-Z0-9_-]{3,80}$/.test(targetId)) {
            return res.status(400).json({ ok: false, error: 'ID riwayat tidak valid.' });
        }
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const requesterName = normalizeStudentName(body.studentName);
        const isAdmin = body.isAdmin === true;
        if (!requesterName) {
            return res.status(400).json({ ok: false, error: 'Nama siswa diperlukan.' });
        }

        try {
            const result = await storage.mutateDb((draft) => {
                const found = draft.results.find((r) => r.id === targetId);
                if (!found) return { status: 404 };
                if (!isAdmin && found.studentName !== requesterName) {
                    return { status: 403 };
                }
                draft.results = draft.results.filter((r) => r.id !== targetId);
                return { status: 200 };
            });

            if (result.extra && result.extra.status === 404) {
                return res.status(404).json({ ok: false, error: 'Riwayat tidak ditemukan.' });
            }
            if (result.extra && result.extra.status === 403) {
                return res.status(403).json({ ok: false, error: 'Hanya pemilik atau admin yang dapat menghapus.' });
            }
            broadcastWsJson({ type: 'db:updated', updatedAtMs: result.db.updatedAtMs });
            return res.json({
                ok: true,
                updatedAtMs: result.db.updatedAtMs,
                results: result.db.results
            });
        } catch (_err) {
            return res.status(503).json({ ok: false, error: 'Gagal menghapus riwayat.' });
        }
    });

    const ttsCache = new Map();
    const MAX_TTS_CACHE = 400;

    function sendTtsAudioResponse(req, res, entry) {
        const buf = entry.buffer;
        const total = buf.length;
        res.set('Content-Type', entry.contentType || 'audio/mpeg');
        res.set('Cache-Control', 'public, max-age=86400');
        res.set('Accept-Ranges', 'bytes');
        res.set('X-Content-Type-Options', 'nosniff');

        const rangeHeader = String(req.headers.range || '').trim();
        if (rangeHeader) {
            const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader);
            if (!match) {
                res.set('Content-Range', `bytes */${total}`);
                return res.status(416).end();
            }
            const startRaw = match[1];
            const endRaw = match[2];
            let start = startRaw ? parseInt(startRaw, 10) : 0;
            let end = endRaw ? parseInt(endRaw, 10) : (total - 1);
            if (!startRaw && endRaw) {
                const suffixLen = parseInt(endRaw, 10);
                start = Math.max(0, total - suffixLen);
                end = total - 1;
            }
            if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || end < start) {
                res.set('Content-Range', `bytes */${total}`);
                return res.status(416).end();
            }
            end = Math.min(end, total - 1);
            const chunk = buf.subarray(start, end + 1);
            res.set('Content-Range', `bytes ${start}-${end}/${total}`);
            res.set('Content-Length', String(chunk.length));
            return res.status(206).send(chunk);
        }

        res.set('Content-Length', String(total));
        return res.status(200).send(buf);
    }

    async function fetchTtsAudioBuffer(text, lang) {
        const encoded = encodeURIComponent(text);
        const urls = [
            `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encoded}`,
            `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${encodeURIComponent(lang)}&q=${encoded}`,
            `https://translate.google.com/translate_tts?ie=UTF-8&client=gtx&tl=${encodeURIComponent(lang)}&q=${encoded}`
        ];
        for (const url of urls) {
            try {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 8000);
                const resp = await fetch(url, {
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                        'Accept': 'audio/mpeg,audio/*;q=0.9,*/*;q=0.8',
                        'Referer': 'https://translate.google.com/'
                    },
                    signal: controller.signal
                }).finally(() => clearTimeout(timer));
                if (!resp.ok) continue;
                const ct = String(resp.headers.get('content-type') || '').toLowerCase();
                if (!ct.includes('audio') && !ct.includes('octet-stream')) continue;
                const buf = Buffer.from(await resp.arrayBuffer());
                if (buf.length > 200) {
                    return { buffer: buf, contentType: 'audio/mpeg' };
                }
            } catch (_e) {}
        }
        return null;
    }

    app.get('/api/tts', async (req, res) => {
        const rawQ = sanitizeText(req.query.q, 220).replace(/\s+/g, ' ').trim();
        const rawLang = String(req.query.tl || req.query.lang || 'ja').trim().toLowerCase();
        const lang = rawLang === 'id' ? 'id' : 'ja';
        if (!rawQ) {
            return res.status(400).json({ ok: false, error: 'Teks audio kosong.' });
        }
        const cacheKey = `${lang}:${rawQ}`;
        const cached = ttsCache.get(cacheKey);
        if (cached) {
            return sendTtsAudioResponse(req, res, cached);
        }
        const fetched = await fetchTtsAudioBuffer(rawQ, lang);
        if (!fetched) {
            return res.status(502).json({ ok: false, error: 'Audio TTS sementara tidak tersedia.' });
        }
        if (ttsCache.size >= MAX_TTS_CACHE) {
            const oldestKey = ttsCache.keys().next().value;
            if (oldestKey !== undefined) ttsCache.delete(oldestKey);
        }
        ttsCache.set(cacheKey, fetched);
        return sendTtsAudioResponse(req, res, fetched);
    });

    app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three', 'build'), { maxAge: '7d' }));
    app.use('/vendor/three-addons', express.static(path.join(__dirname, 'node_modules', 'three', 'examples', 'jsm'), { maxAge: '7d' }));

    app.use(express.static(__dirname, { index: 'index.html' }));

    app.get('*', (_req, res) => {
        res.sendFile(path.join(__dirname, 'index.html'));
    });

    return { app, httpServer, wss, storage };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
    const PORT = Number(process.env.PORT) || 3000;
    const HOST = '0.0.0.0';
    const { httpServer } = createApp();
    httpServer.listen(PORT, HOST, () => {
        console.log(`Server running on http://${HOST}:${PORT}`);
    });
}

export {
    createApp,
    createSharedStorage,
    normalizeDatabase,
    mergeStudentRecords,
    sanitizeCustomBabs,
    sanitizePresencePayload
};
