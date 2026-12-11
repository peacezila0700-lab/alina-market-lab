# ALINA Market Lab — Firestore Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Strict Owner Isolation**: A user can only read, list, create, update, or delete documents under `/users/{userId}` where `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **Parent Existence (Master Gate)**: Subcollection writes (`/records/{recordId}`, `/audit_trail/{eventId}`) require the parent `/users/{userId}` profile document to exist with `ownerId == request.auth.uid`.
3. **Immutable Audit Trail**: Documents in `/users/{userId}/audit_trail/{eventId}` are strictly append-only (`allow update, delete: if false`).
4. **Terminal State Lock**: Once a `VaultRecord` reaches `status == 'closed'` or `status == 'resolved'`, updates are blocked to preserve historical journal/news truth integrity.
5. **Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time` on create and update.
6. **No Shadow Fields / ID Poisoning**: Strict `hasAll` + `hasOnly` key allowlists, explicit `.size()` caps on every string, and `isValidId()` regex guards on every single-document ID.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice`.
2. Cross-user read (`bob` reading `/users/alice/records/r1`).
3. Unverified email write (`email_verified == false`).
4. Identity spoofing (`ownerId: "victim"` inside `/users/alice`).
5. Shadow field injection (`{ ..., isAdmin: true }` on create or update).
6. ID poisoning (200-character or `../` document ID).
7. Oversized string denial-of-wallet (`notes` > 4000 chars or `title` > 240 chars).
8. Forged timestamp (`createdAt` != `request.time`).
9. Immutable field mutation (changing `createdAt` or `ownerId` on update).
10. Terminal state bypass (updating a `VaultRecord` whose existing `status == 'resolved'`).
11. Audit trail tampering (`update` or `delete` on `/users/alice/audit_trail/e1`).
12. Orphaned subcollection write (creating `/users/alice/records/r1` when `/users/alice` does not exist).
