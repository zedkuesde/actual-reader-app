import { defaultDatabaseFile, openAppDatabase } from '../cards/card-routes.ts';
import { setConsentDate } from './sync-service.ts';

const [date, ...extra] = process.argv.slice(2);
if (!date || extra.length) {
  throw new Error('Usage: npm run consent:set -- YYYY-MM-DD');
}
const db = openAppDatabase(defaultDatabaseFile());
try {
  setConsentDate(db, date);
} finally {
  db.close();
}
