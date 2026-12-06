import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { stdin, stdout, stderr } from 'node:process';
import { defaultDatabaseFile, openAppDatabase } from '../cards/card-routes.ts';
import { createUser } from './auth.ts';

async function question(label: string, hidden = false) {
  const silent = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const prompt = createInterface({
    input: stdin,
    output: hidden ? silent : stdout,
    terminal: true,
  });
  if (hidden) stdout.write(label);
  try {
    return await prompt.question(hidden ? '' : label);
  } finally {
    prompt.close();
    if (hidden) stdout.write('\n');
  }
}

async function main() {
  if (!stdin.isTTY || !stdout.isTTY || process.argv.length !== 2) {
    stderr.write('Utilisez un terminal interactif, sans argument.\n');
    process.exitCode = 1;
    return;
  }

  const name = await question('Nom : ');
  const password = await question(
    'Mot de passe (12 caractères minimum) : ',
    true,
  );
  const confirmation = await question('Confirmer le mot de passe : ', true);
  if (password !== confirmation) {
    stderr.write('Les mots de passe ne correspondent pas.\n');
    process.exitCode = 1;
    return;
  }

  const db = openAppDatabase(defaultDatabaseFile());
  try {
    await createUser(db, name, password);
    stdout.write('Utilisateur créé.\n');
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch {
    stderr.write(
      'Impossible de créer l’utilisateur. Vérifiez le nom, le mot de passe et la base.\n',
    );
    process.exitCode = 1;
  }
}
