/**
 * Makes the single-password hash for OWNER_PASSWORD_HASH (signs in as the user "owner").
 * For several people, each with their own username, use `npm run user` instead.
 *
 *   npm run set-password
 *
 * It asks for the password twice (typing is hidden), checks it is at least 12 characters, and prints
 * one line to paste into .env.local. The password itself is never stored or printed, and the script
 * never touches any file. Run it again to change the password; restart the app afterwards. Existing
 * sign-ins stay valid until they expire or you delete the rows in the sessions table.
 *
 * For scripts and tests only: `--stdin` reads the password from standard input instead.
 */
import { hashPassword, MIN_PASSWORD_LENGTH } from "../lib/password";
import { askNewPassword } from "./prompt";

async function main() {
  const password = await askNewPassword("New owner password", MIN_PASSWORD_LENGTH);
  const hash = await hashPassword(password);
  console.log("\nAdd this line to .env.local (replace any older OWNER_PASSWORD_HASH line), then restart the app:\n");
  console.log(`OWNER_PASSWORD_HASH=${hash}\n`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "Could not make a hash.");
  process.exit(1);
});
