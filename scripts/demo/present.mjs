#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { androidPaths, batch, ensureDocker, launch, prepareAndroid } from "./windows.mjs";

// Compose reserves stdout for the provider protocol. Never forward child logs
// (or the private fixture configuration) to the desktop clients.
const args = process.argv.slice(2);
if (args.includes("metadata")) process.exit(0);
const direct = ["demo", "supabase"].includes(args[0]) &&
  (args.length === 1 || (args.length === 2 && args[1] === "down"));
const report = (type, message) => console.log(direct ? message : JSON.stringify({ type, message }));
const cloud = direct ? args[0] === "supabase" : args.includes("--project-name=hh-supabase-desktop");
if (!direct && ((!cloud && !args.includes("--project-name=hh-desktop")) || args.at(-1) !== "presentation")) {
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
const windows = process.platform === "win32";
const env = Object.fromEntries([
  "HOME", "USER", "PATH", "LANG", "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS",
  "JAVA_HOME", "PUB_CACHE", "FLUTTER_BIN", "TMPDIR", "DOCKER_CONFIG", "HH_AVD",
  ...Object.keys(process.env).filter(key => /^(XDG_|ANDROID_)/.test(key)),
  "USERPROFILE", "USERNAME", "SystemRoot", "windir", "ComSpec", "LOCALAPPDATA", "APPDATA", "ProgramData",
  "ProgramFiles", "ProgramFiles(x86)", "HOMEDRIVE", "HOMEPATH", "TEMP", "TMP", "PATHEXT",
  "PROCESSOR_ARCHITECTURE", "PROCESSOR_ARCHITEW6432", "OS",
].filter(key => process.env[key]).map(key => [key, process.env[key]]));
const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT || join(homedir(), "Android/Sdk");
const { adb, emulator } = windows ? androidPaths(env) :
  { adb: join(sdk, "platform-tools/adb"), emulator: join(sdk, "emulator/emulator") };
const flutterName = windows ? "flutter.bat" : "flutter";
const localFlutter = resolve(".tools/flutter/bin", flutterName);
const flutter = env.FLUTTER_BIN ? (env.FLUTTER_BIN.startsWith(".") ? resolve(env.FLUTTER_BIN) : env.FLUTTER_BIN)
  : existsSync(localFlutter) ? localFlutter : flutterName;
let step;
function run(command, argv, extra = {}, timeout = 30000, cwd) {
  const options = {
    env: { ...env, ...extra }, encoding: "utf8", stdio: "pipe", timeout, cwd, maxBuffer: 16 * 1024 * 1024,
  };
  if (direct && command === flutter && argv[0] === "build") options.stdio = "inherit";
  if (windows && command === "npm") {
    if (process.env.npm_execpath) return execFileSync(process.execPath, [process.env.npm_execpath, ...argv], options).trim();
    command = "npm.cmd";
  }
  const execute = windows && /\.(cmd|bat)$/i.test(command) ? batch : execFileSync;
  return execute(command, argv, options)?.trim();
}
function phase(message) {
  step = message;
  report("info", message);
}

function activeDevice() {
  const devices = run(adb, ["devices"]).split(/\r?\n/)
    .map(row => row.match(/^(emulator-\d+)\s+(?:offline|device)\b/)?.[1]).filter(Boolean);
  if (devices.length > 1) throw Error("multiple");
  return devices[0];
}

async function device(selected) {
  phase("Checking Android emulator");
  if (!activeDevice()) {
    phase("Starting Android emulator (select an AVD with HH_AVD if needed)");
    if (windows) {
      if (!selected) throw Error("avd");
      await launch(emulator, ["-avd", selected], env);
    } else {
      const avds = run(emulator, ["-list-avds"]).split("\n").filter(Boolean);
      const id = env.HH_AVD || (avds.length === 1 && avds[0]);
      if (!id || !avds.includes(id)) throw Error("avd");
      // Keep the GUI alive after short-lived terminals close the Compose process.
      if (existsSync("/run/systemd/system") && existsSync("/usr/bin/systemd-run")) {
        run("systemd-run", ["--user", "--collect", "--unit=hh-demo-emulator",
          emulator, "-avd", id]);
      } else {
        run(flutter, ["emulators", "--launch", id], {}, 90000);
      }
    }
  }
  phase("Waiting for Android to finish booting");
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    const id = activeDevice();
    if (id) {
      let booted = false;
      try {
        booted = run(adb, ["-s", id, "shell", "getprop", "sys.boot_completed"], {}, 5000) === "1";
      } catch { /* ADB can be offline while Android starts. */ }
      if (booted) {
        const expected = selected || env.HH_AVD;
        if (windows && expected && run(adb, ["-s", id, "emu", "avd", "name"]).split("\n")[0].trim() !== expected) {
          throw Error("avd");
        }
        return id;
      }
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
    ...["lib", "assets", "android", "pubspec.yaml", "pubspec.lock"].map(path => app + "/" + path)]);
  for (const path of paths.split("\0").filter(Boolean).sort()) {
    if (existsSync(path)) hash.update(path).update(readFileSync(path));
  }
  const fingerprint = hash.digest("hex");
  if (existsSync(apk) && existsSync(stamp) && readFileSync(stamp, "utf8") === fingerprint) return apk;
  phase("Building Flutter APK for " + variant);
  const buildEnv = {
    FLUTTER_BIN: flutter,
    PATIENT_APP_API_BASE_URL: `http://10.0.2.2:${gatewayPort}`,
    ORG_GRADLE_PROJECT_hhDesktopVariant: variant,
    GRADLE_OPTS: "-Dorg.gradle.daemon=false -Dorg.gradle.workers.max=2 -Dorg.gradle.jvmargs=-Xmx1536m",
  };
  if (windows) {
    run(flutter, ["build", "apk", "--debug", "--dart-define=API_BASE_URL=" + buildEnv.PATIENT_APP_API_BASE_URL],
      buildEnv, 1200000, app);
  } else {
    run("scripts/flutter-patient.sh", ["build", "--debug"], buildEnv, 600000);
  }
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
  if (existing && !(direct && process.env.HH_REBUILD === "1")) {
    try { health(); ready = true; } catch { /* Bring an incomplete stack back up. */ }
  }
  if (!ready) {
    phase("Building and starting hh-show (ports 15174 and 18080, first build can take several minutes)");
    run("npm", ["run", "demo:up"], { HH_DESKTOP_DEMO: "1" }, 1200000);
    phase("Checking all seven applications");
    health();
  }
  if (stack.port("api-gateway", 8080) !== gatewayPort || stack.port("clinic-management-web", 5174) !== webPort) throw Error("ports");
}

async function present() {
  if (windows) await ensureDocker(run, env, phase);
  phase("Validating configuration for " + variant);
  init();
  let selected;
  if (windows) {
    phase("Checking Git and Flutter SDK (flutter.bat on PATH)");
    run("git", ["--version"]);
    run(flutter, ["--version"], {}, 600000);
    selected = await prepareAndroid({ env, run, phase, active: activeDevice });
  }
  if (direct && !cloud && !existsSync("node_modules")) {
    phase("Installing demo dependencies with npm ci");
    run("npm", ["ci"], {}, 900000);
  }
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
  if (windows) run("rundll32.exe", ["url.dll,FileProtocolHandler", web]);
  else run("xdg-open", [web]);
  const id = await device(selected);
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
  if ((direct && args.length === 1) || args.includes("up")) await present();
  else if (args.includes("down")) {
    phase("Stopping " + stack.project);
    if (cloud) compose(["down"]);
    else if (existsSync(join(directory, "fixtures.env"))) run("npm", ["run", "demo:down"], { HH_DESKTOP_DEMO: "1" }, 180000);
  } else throw Error("action");
} catch (error) {
  const hints = {
    multiple: "Keep a single Android emulator running.",
    avd: "Open one emulator or set HH_AVD to an installed AVD name.",
    timeout: windows ? "Check virtualization and Windows Hypervisor Platform. See docs/android-setup.md." : "Check Android Emulator.",
    jdk: "Set JAVA_HOME to a JDK 17+ installation.",
    license: "Run in an interactive terminal and review Google's SDK license.",
    checksum: "Unexpected SDK archive checksum. Nothing was extracted.",
    abi: "Automatic AVD creation requires Windows x64.",
    "windows-containers": "Switch Docker Desktop to Linux containers.",
    "docker-timeout": "Check Docker Desktop and run docker info.",
    "sdk-incomplete": "Review SDK licenses and check ANDROID_HOME.",
    "tools-conflict": "Repair cmdline-tools/19.0 in Android Studio SDK Manager.",
    "avd-create": "Check your Android Virtual Device in Device Manager.",
    "image": "Verify the Android 15 Google APIs x86_64 image in SDK Manager.",
  };
  const hint = hints[error.message] || "See docs/docker-setup.md for diagnostics.";
  report("error", `${step} failed. ${hint}`);
  process.exitCode = 1;
}
