/**
 * Manage reviewer accounts from the terminal. Stop nothing: the app reads accounts on every sign-in.
 *
 *   npm run user -- add alex          asks for the password twice (hidden)
 *   npm run user -- passwd alex       change a password; ends that person's sign-ins
 *   npm run user -- remove alex       delete the account and end its sign-ins
 *   npm run user -- list              usernames only
 *
 * Passwords are never printed or stored; only a scrypt hash goes in the database. There is no
 * sign-up page and no admin web page on purpose: whoever can run this on the server decides who
 * may review. Turn sign-in on with REQUIRE_LOGIN=1 in .env.local. Uses DB_PATH.
 * For scripts and tests only: add --stdin to read the password from standard input.
 */
import { openDb } from "../db/client";
import { loadEnvLocal } from "../lib/load-env";
import { MIN_PASSWORD_LENGTH } from "../lib/password";
import { addUser, listUsers, removeUser, setUserPassword } from "../lib/users";
import { askNewPassword } from "./prompt";

async function main() {
  loadEnvLocal();
  const [cmd, name] = process.argv.slice(2).filter((a) => a !== "--stdin");
  const { db, sqlite } = openDb(process.env.DB_PATH ?? "./enquireroute.db");
  try {
    if (cmd === "list") {
      const rows = listUsers(db);
      console.log(rows.length ? rows.map((r) => r.username).join("\n") : "No accounts yet. Add one with: npm run user -- add <username>");
    } else if (cmd === "add" && name) {
      const u = await addUser(db, name, await askNewPassword(`Password for ${name}`, MIN_PASSWORD_LENGTH));
      console.log(`Added "${u}". Set REQUIRE_LOGIN=1 in .env.local to require sign-in.`);
    } else if (cmd === "passwd" && name) {
      await setUserPassword(db, name, await askNewPassword(`New password for ${name}`, MIN_PASSWORD_LENGTH));
      console.log(`Password changed for "${name}". Their sign-ins were ended.`);
    } else if (cmd === "remove" && name) {
      console.log(removeUser(db, name) ? `Removed "${name}" and ended their sign-ins.` : "No such user.");
    } else {
      console.error("Usage: npm run user -- add|passwd|remove <username>   or   npm run user -- list");
      process.exitCode = 1;
    }
  } finally {
    sqlite.close();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "That did not work.");
  process.exit(1);
});
