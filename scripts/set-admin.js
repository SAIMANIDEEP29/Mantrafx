const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { dir, store, ensureAdminSeeded } = require('../lib/db');
const { hashPassword } = require('../lib/auth');

function promptHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (ans) => {
      rl.close();
      resolve(ans);
    });
  });
}

(async () => {
  await ensureAdminSeeded();
  let nextPass = process.argv[2];
  if (nextPass === '--random') {
    nextPass = crypto.randomBytes(16).toString('hex');
  }
  if (!nextPass) {
    nextPass = (await promptHidden('Enter new admin password (min 8 chars): ')).trim();
  }
  if (!nextPass || nextPass.length < 8 || nextPass.length > 128) {
    console.error('Password must be 8–128 characters.');
    process.exit(1);
  }

  const admin = store.getAdminUser();
  const hash = await hashPassword(nextPass);
  if (admin) {
    store.updateUserPassword(admin.id, hash);
  } else {
    store.createUser({
      email: 'mantra.fx.26@gmail.com',
      name: 'Mantra FX Admin',
      role: 'admin',
      password_hash: hash,
    });
  }

  const keyFile = path.join(dir, 'admin-password.txt');
  if (process.argv[2] === '--random') {
    fs.writeFileSync(keyFile, nextPass, { mode: 0o600 });
    console.log('Generated new random admin password in', keyFile);
  } else if (fs.existsSync(keyFile)) {
    fs.unlinkSync(keyFile);
  }
  console.log('Admin password updated and previous sessions revoked (token_version incremented).');
})();
