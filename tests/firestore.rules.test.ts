import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules enforces default-deny, email_verified, owner isolation, and immutable audit trail', () => {
  const rules = fs.readFileSync(rulesPath, 'utf-8');
  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /function isValidId\(id\)/);
  assert.match(rules, /function isValidUserVaultProfile\(data, userId\)/);
  assert.match(rules, /function isValidVaultRecord\(data, userId\)/);
  assert.match(rules, /function isValidAuditTrailEvent\(data, userId\)/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /!\(existing\(\)\.status in \['closed', 'resolved'\]\)/);
  assert.match(rules, /match \/audit_trail\/\{eventId\}[\s\S]*allow update: if false;[\s\S]*allow delete: if false;/);
  assert.match(rules, /allow list: if isOwner\(userId\) && resource\.data\.ownerId == request\.auth\.uid;/);
});

test('firebase-blueprint.json entities match firestore.rules field validation constraints', () => {
  const bp = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8'));
  assert.ok(bp.entities.UserVaultProfile);
  assert.ok(bp.entities.VaultRecord);
  assert.ok(bp.entities.AuditTrailEvent);
  assert.equal(bp.entities.VaultRecord.properties.title.maxLength, 240);
  assert.equal(bp.entities.VaultRecord.properties.notes.maxLength, 4000);
  assert.equal(bp.entities.AuditTrailEvent.properties.summary.maxLength, 600);
  assert.ok(bp.entities.AuditTrailEvent.properties.venue.enum.includes('alpaca_paper'));
  const rules = fs.readFileSync(rulesPath, 'utf-8');
  assert.match(rules, /'alpaca_paper'/);
});
