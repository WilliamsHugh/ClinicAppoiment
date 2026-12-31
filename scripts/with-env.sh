#!/usr/bin/env sh
set -eu

if [ "$#" -eq 0 ]; then
  echo "Usage: scripts/with-env.sh <command> [args...]" >&2
  exit 2
fi

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
repo_root=$(CDPATH= cd -- "$script_dir/.." && pwd)
env_file=${CLINIC_ENV_FILE:-$repo_root/.env}

# The root file also holds service credentials. Only pass public app settings
# and tool paths to Flutter. Keep values already exported by the caller.
exec node -e '
  const { spawnSync } = require("node:child_process");
  const { existsSync, readFileSync } = require("node:fs");
  const { parseEnv } = require("node:util");
  const [file, command, ...args] = process.argv.slice(1);
  const values = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  const env = { ...values, ...process.env };
  if (command.endsWith("flutter-patient.sh")) {
    const allowed = ["PATIENT_APP_API_BASE_URL", "FLUTTER_BIN", "FLUTTER_DEVICE_ID",
      "JAVA_HOME", "ANDROID_HOME", "ANDROID_SDK_ROOT", "PUB_CACHE"];
    for (const key of Object.keys(env)) {
      if (allowed.includes(key)) continue;
      if (!(key in process.env) || /^(SUPABASE_|PG[A-Z]+$)|DATABASE_|_INTERNAL_API_TOKEN$|_SERVICE_URL$|PASSWORD_RECOVERY_/.test(key)) {
        delete env[key];
      }
    }
  }
  const result = spawnSync(command, args, { env, stdio: "inherit" });
  if (result.error) {
    console.error(result.error.message);
    process.exit(127);
  }
  if (result.signal) {
    console.error(`Command terminated by ${result.signal}`);
    process.exit(1);
  }
  process.exit(result.status ?? 1);
' "$env_file" "$@"
