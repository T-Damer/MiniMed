/** Only run via the operator's diary-admin.sh. Never print the invitation or credentials. */
import { writeFileSync } from 'node:fs';
import { inviteProof, inviteStorageKey } from '@localmed/diary-sync';
import { EnvironCredentialsProvider } from '@ydbjs/auth/environ';
import { Driver } from '@ydbjs/core';
import { newInviteCode } from '#server/invites';
import { YdbStore } from '#server/ydb-store';

const connection = process.env['DIARY_YDB'];
const file = process.argv[2];
if (!connection || !file) throw new Error('Missing YDB connection or output file');
const credentials = new EnvironCredentialsProvider(connection);
const driver = new Driver(connection, {
  credentialsProvider: credentials,
  ...(credentials.secureOptions ? { secureOptions: credentials.secureOptions } : {}),
});
try {
  await driver.ready();
  const store = new YdbStore(driver);
  // Two groups cannot be mistaken for a personal three-group access code.
  const code = newInviteCode().slice(0, 9);
  const digest = await inviteStorageKey(await inviteProof(code));
  writeFileSync(file, code + '\n', { flag: 'wx', mode: 0o600 });
  await store.setSetting('pilot_invite_digest', digest);
  if ((await store.setting('pilot_invite_digest')) !== digest)
    throw new Error('Pilot setting not confirmed');
  console.info('Pilot invitation updated and verified.');
} finally {
  await driver.close();
}
