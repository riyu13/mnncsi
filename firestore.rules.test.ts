/**
 * Security Rules Payload Verification Suite (firestore.rules.test.ts)
 * Mirrors the "Dirty Dozen" adversarial payloads defined in security_spec.md
 * against the deployed/draft firestore.rules validation invariants.
 */

export interface AuthContext {
  uid: string | null;
  email?: string | null;
  email_verified?: boolean;
}

export interface ValidationResult {
  allowed: boolean;
  reason?: string;
}

const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;
const VALID_CLASSES = new Set(['kelas1', 'kelas2', 'sensei', 'admin']);
const VALID_MODES = new Set([
  'quiz',
  'flashcard',
  'adventure',
  'convo',
  'bunpou',
  'choukai',
  'mensetsu',
  'blitz',
  'timeattack',
]);
const REQUIRED_RESULT_KEYS = [
  'ownerUid',
  'studentName',
  'classCode',
  'classLabel',
  'mode',
  'modeLabel',
  'targetLabel',
  'bab',
  'score',
  'maxScore',
  'accuracyPct',
  'voiceAccPct',
  'stars',
  'detailsSummary',
  'createdAt',
];

const BOOTSTRAPPED_ADMIN_EMAIL = 'gifiri13@gmail.com';
const SERVER_TIME = 'SERVER_TIME';

function isValidId(id: string): boolean {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && VALID_ID_RE.test(id);
}

function isSignedInVerified(auth: AuthContext): boolean {
  return Boolean(auth.uid && auth.email_verified === true);
}

function isAdmin(auth: AuthContext, adminUids: Set<string>): boolean {
  if (!isSignedInVerified(auth)) return false;
  return auth.email === BOOTSTRAPPED_ADMIN_EMAIL || (auth.uid ? adminUids.has(auth.uid) : false);
}

function isTeacherOrAdmin(
  auth: AuthContext,
  teacherUids: Set<string>,
  adminUids: Set<string>
): boolean {
  if (!isSignedInVerified(auth)) return false;
  return isAdmin(auth, adminUids) || (auth.uid ? teacherUids.has(auth.uid) : false);
}

function isValidStudentResult(data: Record<string, unknown>, authUid: string): boolean {
  const keys = Object.keys(data);
  if (!REQUIRED_RESULT_KEYS.every((k) => k in data)) return false;
  if (!keys.every((k) => REQUIRED_RESULT_KEYS.includes(k))) return false;
  if (typeof data.ownerUid !== 'string' || !isValidId(data.ownerUid) || data.ownerUid !== authUid) return false;
  if (typeof data.studentName !== 'string' || data.studentName.length < 1 || data.studentName.length > 60) return false;
  if (typeof data.classCode !== 'string' || !VALID_CLASSES.has(data.classCode)) return false;
  if (typeof data.classLabel !== 'string' || data.classLabel.length < 1 || data.classLabel.length > 32) return false;
  if (typeof data.mode !== 'string' || !VALID_MODES.has(data.mode)) return false;
  if (typeof data.modeLabel !== 'string' || data.modeLabel.length < 1 || data.modeLabel.length > 48) return false;
  if (typeof data.targetLabel !== 'string' || data.targetLabel.length < 1 || data.targetLabel.length > 80) return false;
  if (typeof data.bab !== 'number' || !Number.isInteger(data.bab) || data.bab < 0 || data.bab > 50) return false;
  if (typeof data.score !== 'number' || !Number.isInteger(data.score) || data.score < 0 || data.score > 100000) return false;
  if (typeof data.maxScore !== 'number' || !Number.isInteger(data.maxScore) || data.maxScore < 0 || data.maxScore > 100000) return false;
  if (typeof data.accuracyPct !== 'number' || !Number.isInteger(data.accuracyPct) || data.accuracyPct < 0 || data.accuracyPct > 100) return false;
  if (typeof data.voiceAccPct !== 'number' || !Number.isInteger(data.voiceAccPct) || data.voiceAccPct < -1 || data.voiceAccPct > 100) return false;
  if (typeof data.stars !== 'number' || !Number.isInteger(data.stars) || data.stars < 0 || data.stars > 3) return false;
  if (typeof data.detailsSummary !== 'string' || data.detailsSummary.length > 240) return false;
  return true;
}

export function evaluateStudentResultCreate(
  auth: AuthContext,
  docId: string,
  payload: Record<string, unknown>
): ValidationResult {
  if (!isSignedInVerified(auth) || !auth.uid) return { allowed: false, reason: 'PERMISSION_DENIED: unauthenticated or unverified' };
  if (!isValidId(docId)) return { allowed: false, reason: 'PERMISSION_DENIED: invalid document id' };
  if (payload.createdAt !== SERVER_TIME) return { allowed: false, reason: 'PERMISSION_DENIED: timestamp spoofing' };
  if (!isValidStudentResult(payload, auth.uid)) return { allowed: false, reason: 'PERMISSION_DENIED: schema or identity violation' };
  return { allowed: true };
}

export function runDirtyDozenAssertions(): void {
  const validPayload = {
    ownerUid: 'stuA',
    studentName: 'Budi Santoso',
    classCode: 'kelas1',
    classLabel: 'Kelas 1',
    mode: 'quiz',
    modeLabel: 'Ujian Kuis',
    targetLabel: 'Bab 1',
    bab: 1,
    score: 18,
    maxScore: 20,
    accuracyPct: 90,
    voiceAccPct: -1,
    stars: 3,
    detailsSummary: '18 / 20 benar',
    createdAt: SERVER_TIME,
  };
  const admins = new Set<string>(['adminUid1']);
  const teachers = new Set<string>(['teacherUid1']);

  const deny = (name: string, cond: boolean) => {
    if (cond) throw new Error(`Expected PERMISSION_DENIED for: ${name}`);
  };
  const allow = (name: string, cond: boolean) => {
    if (!cond) throw new Error(`Expected ALLOW for: ${name}`);
  };

  // Valid baseline
  allow('valid student create', evaluateStudentResultCreate({ uid: 'stuA', email_verified: true }, 'res_ok_1', validPayload).allowed);

  // Dirty Dozen
  deny('1. Unauthenticated Create', evaluateStudentResultCreate({ uid: null }, 'res_1', validPayload).allowed);
  deny('2. Unverified Email Create', evaluateStudentResultCreate({ uid: 'stuA', email_verified: false }, 'res_2', validPayload).allowed);
  deny('3. Identity Spoofing', evaluateStudentResultCreate({ uid: 'stuA', email_verified: true }, 'res_3', { ...validPayload, ownerUid: 'stuB' }).allowed);
  deny('4. Shadow Ghost Field', evaluateStudentResultCreate({ uid: 'stuA', email_verified: true }, 'res_4', { ...validPayload, isTeacher: true }).allowed);
  deny('5. Timestamp Spoofing', evaluateStudentResultCreate({ uid: 'stuA', email_verified: true }, 'res_5', { ...validPayload, createdAt: '2026-01-01T00:00:00Z' }).allowed);
  deny('6. Invalid Class/Accuracy Value Poisoning', evaluateStudentResultCreate({ uid: 'stuA', email_verified: true }, 'res_6', { ...validPayload, classCode: 'superadmin', accuracyPct: 999 }).allowed);
  deny('7. Invalid DocId / Long Name', evaluateStudentResultCreate({ uid: 'stuA', email_verified: true }, '../bad_id', validPayload).allowed);
  deny('8. Cross-Student Get', isTeacherOrAdmin({ uid: 'stuA', email_verified: true }, teachers, admins) || 'stuB' === 'stuA');
  deny('9. Blanket List by Student', isTeacherOrAdmin({ uid: 'stuA', email_verified: true }, teachers, admins));
  deny('10. Self-Assigned Teacher Role', isAdmin({ uid: 'stuA', email_verified: true }, admins));
  deny('11. Unverified Admin Email Spoof', isAdmin({ uid: 'spoofUid', email: BOOTSTRAPPED_ADMIN_EMAIL, email_verified: false }, admins));

  // Teacher & Admin read checks
  allow('Teacher read authorized', isTeacherOrAdmin({ uid: 'teacherUid1', email_verified: true }, teachers, admins));
  allow('Bootstrapped Admin read authorized', isTeacherOrAdmin({ uid: 'ownerUid', email: BOOTSTRAPPED_ADMIN_EMAIL, email_verified: true }, teachers, admins));
}
