#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

// Compose reserves stdout for the provider protocol. Never forward child logs
// (or the private fixture configuration) to the desktop clients.
const report = (type, message) => console.log(JSON.stringify({ type, message }));
const args = process.argv.slice(2);
if (args.includes("metadata")) process.exit(0);
const cloud = args.includes("--project-name=hh-supabase-desktop");
if ((!cloud && !args.includes("--project-name=hh-desktop")) || args.at(-1) !== "presentation") {
  report("error", "Use compose.demo.yaml or compose.supabase.yaml from the repository root.");
  process.exit(1);
}
process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
if (!cloud) process.env.HH_DESKTOP_DEMO = "1";
const stack = cloud ? await import("./supabase.mjs") : await import("./runtime.mjs");
const { compose, directory, gatewayPort, webPort, init } = stack;
const variant = cloud ? "supabase" : "demo";
const applicationId = "com.clinic.patient_app." + variant;
const web = `http://localhost:${webPort}/auth`;
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(homedir(), "Android/Sdk");
const adb = join(sdk, "platform-tools/adb");
const flutter = process.env.FLUTTER_BIN || (existsSync(".tools/flutter/bin/flutter") ? ".tools/flutter/bin/flutter" : "flutter");
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(HOME|USER|PATH|LANG|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|XDG_.*|JAVA_HOME|ANDROID_.*|PUB_CACHE|FLUTTER_BIN|TMPDIR|DOCKER_CONFIG)$/.test(key)));
let step;
function run(command, argv, extra = {}, timeout = 30000) {
  return execFileSync(command, argv, {
    env: { ...env, ...extra }, encoding: "utf8", stdio: "pipe", timeout, maxBuffer: 8 * 1024 * 1024,
  }).trim();
}
function phase(message) {
  step = message;
  report("info", message);
}

async function device() {
  phase("Checking Android emulator (set ANDROID_HOME and install an AVD)");
  const devices = () => run(adb, ["devices"]).split("\n")
    .map(row => row.match(/^(emulator-\d+)\s+(?:offline|device)\b/)?.[1]).filter(Boolean);
  const active = devices();
  if (active.length > 1) throw Error("multiple");
  if (!active.length) {
    phase("Starting Android emulator (select an AVD with HH_AVD if needed)");
    const avds = run(join(sdk, "emulator/emulator"), ["-list-avds"]).split("\n").filter(Boolean);
    const id = process.env.HH_AVD || (avds.length === 1 && avds[0]);
    if (!id || !avds.includes(id)) throw Error("avd");
    // Keep the GUI alive after short-lived terminals close the Compose process.
    if (existsSync("/run/systemd/system") && existsSync("/usr/bin/systemd-run")) {
      run("systemd-run", ["--user", "--collect", "--unit=hh-demo-emulator",
        join(sdk, "emulator/emulator"), "-avd", id]);
    } else {
      run(flutter, ["emulators", "--launch", id], {}, 90000);
    }
  }
  phase("Waiting for Android to finish booting");
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    const [id] = devices();
    if (id) {
      try {
        if (run(adb, ["-s", id, "shell", "getprop", "sys.boot_completed"], {}, 5000) === "1") return id;
      } catch { /* ADB can be offline while Android starts. */ }
    }
    await wait(2000);
  }
  throw Error("timeout");
}

function patientApk() {
  phase("Checking Flutter build");
  const apk = join(directory, "patient.apk");
  const stamp = apk + ".sha256";
  const app = "apps/patient-app";
  const hash = createHash("sha256").update(gatewayPort);
  const paths = run("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--",
    ...["lib", "assets", "android", "pubspec.yaml", "pubspec.lock"].map(path => join(app, path))]);
  for (const path of paths.split("\0").filter(Boolean).sort()) {
    if (existsSync(path)) hash.update(path).update(readFileSync(path));
  }
  const fingerprint = hash.digest("hex");
  if (existsSync(apk) && existsSync(stamp) && readFileSync(stamp, "utf8") === fingerprint) return apk;
  phase("Building Flutter APK for " + variant);
  run("scripts/flutter-patient.sh", ["build", "--debug"], {
    FLUTTER_BIN: flutter.startsWith(".") ? join(process.cwd(), flutter) : flutter,
    PATIENT_APP_API_BASE_URL: `http://10.0.2.2:${gatewayPort}`,
    ORG_GRADLE_PROJECT_hhDesktopVariant: variant,
    GRADLE_OPTS: "-Dorg.gradle.daemon=false -Dorg.gradle.workers.max=2 -Dorg.gradle.jvmargs=-Xmx1536m",
  }, 600000);
  const output = join(app, "build/app/outputs");
  const metadata = JSON.parse(readFileSync(join(output, "apk/debug/output-metadata.json")));
  if (metadata.applicationId !== applicationId) throw Error("package");
  copyFileSync(join(output, "flutter-apk/app-debug.apk"), apk);
  writeFileSync(stamp, fingerprint);
  return apk;
}

function startDemo() {
  phase("Checking hh-show");
  const health = () => run("npm", ["run", "demo:health"], { HH_DESKTOP_DEMO: "1" }, 60000);
  const existing = existsSync(join(directory, "identities.json")) &&
    compose(["ps", "--status", "running", "--services"], true).split("\n").length === 10;
  let ready = false;
  if (existing) {
    try { health(); ready = true; } catch { /* Bring an incomplete stack back up. */ }
  }
  if (!ready) {
    phase("Building and starting hh-show (ports 15174 and 18080)");
    run("npm", ["run", "demo:up"], { HH_DESKTOP_DEMO: "1" }, 1200000);
    phase("Checking all seven applications");
    health();
  }
  if (stack.port("api-gateway", 8080) !== gatewayPort || stack.port("clinic-management-web", 5174) !== webPort) throw Error("ports");
}

async function present() {
  phase("Validating configuration for " + variant);
  init();
  // Finish Gradle before the Docker build and emulator compete for RAM.
  const apk = patientApk();
  if (cloud) stack.start(phase);
  else startDemo();
  for (const url of [web, `http://127.0.0.1:${gatewayPort}/health`]) {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10000) });
    await response.body?.cancel();
    if (!response.ok) throw Error("HTTP");
  }
  phase(`Opening ${web}`);
  run("xdg-open", [web]);
  const id = await device();
  phase("Installing and opening Health&Human on " + id);
  run(adb, ["-s", id, "install", "-r", apk], {}, 90000);
  const result = run(adb, ["-s", id, "shell", "am", "start", "-W", "-S", "-n",
    applicationId + "/com.clinic.patient_app.MainActivity"]);
  if (!result.includes("Status: ok")) throw Error("launch");
  phase("Checking Gateway from Android");
  const status = run(adb, ["-s", id, "shell",
    `printf 'GET /health HTTP/1.0\\r\\nHost: 10.0.2.2\\r\\n\\r\\n' | toybox nc -w 5 10.0.2.2 ${gatewayPort} | head -1`]);
  if (!status.includes(" 200 ")) throw Error("gateway");
  run(adb, ["-s", id, "shell", "pidof", applicationId]);
  report("info", "Ready: " + web + " and " + id);
}

try {
  if (args.includes("up")) await present();
  else if (args.includes("down")) {
    phase("Stopping " + stack.project);
    if (cloud) compose(["down"]);
    else if (existsSync(join(directory, "fixtures.env"))) run("npm", ["run", "demo:down"], { HH_DESKTOP_DEMO: "1" }, 180000);
  } else throw Error("action");
} catch (error) {
  const hint = error.message === "multiple" ? "Keep a single Android emulator running."
    : "See docs/docker-setup.md for diagnostics.";
  report("error", `${step} failed. ${hint}`);
  process.exitCode = 1;
}
