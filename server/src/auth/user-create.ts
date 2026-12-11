import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { stdin, stdout, stderr } from 'node:process';
import { defaultDatabaseFile, openAppDatabase } from '../cards/card-routes.ts';
import { createUser, userNameSchema } from './auth.ts';

export const userCreateMessages = {
  invalidName:
    'Nom invalide : utilisez entre 1 et 64 caractères sans caractères de contrôle.',
  shortPassword: 'Mot de passe trop court : 12 caractères minimum.',
  usedName: 'Ce nom est déjà utilisé. Choisissez un autre nom.',
  database: 'Base de données inaccessible. Vérifiez son chemin et ses droits.',
} as const;

export function userCreateValidationMessage(name: string, password: string) {
  if (!userNameSchema.safeParse(name).success)
    return userCreateMessages.invalidName;
  if ([...password].length < 12) return userCreateMessages.shortPassword;
  return undefined;
}

export function userCreateFailureMessage(error: unknown) {
  if (
    error instanceof Error &&
    'code' in error &&
    error.code === 'SQLITE_CONSTRAINT_UNIQUE'
  )
    return userCreateMessages.usedName;
  return userCreateMessages.database;
}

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
  const validationMessage = userCreateValidationMessage(name, password);
  if (validationMessage) {
    stderr.write(validationMessage + '\n');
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
  } catch (error) {
    stderr.write(userCreateFailureMessage(error) + '\n');
    process.exitCode = 1;
  }
}
