# Security Specification & Payload-First TDD (`security_spec.md`)

## 1. Data Invariants
1. **Authenticated & Verified Writes**: Every write (`create`, `update`, `delete`) requires `request.auth != null && request.auth.token.email_verified == true`.
2. **Identity Ownership Integrity**: A `student_results/{resultId}` record cannot be created unless `incoming().ownerUid == request.auth.uid`, and `ownerUid` is immutable afterward.
3. **Zero Self-Assigned RBAC Roles**: Students or unprivileged users cannot create or modify `/teachers/{uid}` or `/admins/{uid}` documents, nor read other students' `student_results`. Only the bootstrapped admin (`gifiri13@gmail.com` with `email_verified == true`) or existing `admins/{uid}` can manage `/teachers` and `/admins`.
4. **Strict Field Allowlisting & Boundary Enforcements**: Every `student_results` document must have exact keys (`hasAll` + `hasOnly`), bounded string lengths (`studentName` 1..60, `targetLabel` 1..80, `detailsSummary` 0..240), enum-validated `classCode` and `mode`, bounded numeric ranges (`accuracyPct` 0..100, `voiceAccPct` -1..100, `stars` 0..3, `bab` 0..50), and `createdAt == request.time`.
5. **PII Isolation**: No student emails, phone numbers, or addresses are stored in `student_results` or any shared collection.
6. **Path Variable Hardening**: All document IDs (`resultId`, `teacherUid`, `adminUid`, `docId`) on single-document reads/writes must match `^[a-zA-Z0-9_\-]+$` with length <= 128.
7. **Secure List Queries**: `allow list` on `student_results` enforces `resource.data.ownerUid == request.auth.uid || isTeacherOrAdmin()` so no client can scrape other students' records.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated Create**: Creating `student_results/res_1` with `request.auth == null`.
2. **Unverified Email Create**: Creating `student_results/res_2` when `request.auth.token.email_verified == false`.
3. **Identity Spoofing**: Student A (`uid: stuA`) creating `student_results/res_3` with `ownerUid: "stuB"`.
4. **Shadow Ghost Field Injection**: Student A creating `student_results/res_4` with an extra field `isTeacher: true` or `verified: true`.
5. **Timestamp Spoofing**: Student A creating `student_results/res_5` with a forged past/future `createdAt` (`!= request.time`).
6. **Invalid Class Enum / Value Poisoning**: Student A creating `student_results/res_6` with `classCode: "superadmin"` or `accuracyPct: 999`.
7. **Resource Exhaustion / DoW String**: Student A creating `student_results/res_7` with `studentName` of length 500 or invalid document ID `../../etc/passwd`.
8. **Cross-Student Get Read**: Student A (`stuA`) reading `student_results/res_owned_by_stuB`.
9. **Blanket List Scraping**: Student A querying all `student_results` without scoping to `ownerUid == 'stuA'`.
10. **Self-Assigned Teacher Privilege Escalation**: Student A writing `/teachers/stuA` to make themselves a teacher.
11. **Admin Email Spoofing without Verification**: Request with `token.email == 'gifiri13@gmail.com'` and `token.email_verified == false` attempting to list `student_results` or write `/teachers/stuA`.
12. **Student Tampering / Immutable Field Modification**: Student A updating their own `student_results/res_1` to inflate `score` or change `ownerUid`/`createdAt`.
