import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { pipeline } from "node:stream/promises";
import { setTimeout as wait } from "node:timers/promises";

const image = "system-images;android-35;google_apis;x86_64";
const defaultAvd = "HealthHuman_API_35";
const toolsUrl = "https://dl.google.com/android/repository/commandlinetools-win-13114758_latest.zip";
const toolsHash = "98b565cb657b012dae6794cefc0f66ae1efb4690c699b78a614b4a6a3505b003";

// Only the fixed argument placeholders enter the command line. Expand paths in
// quotes, once, with delayed expansion disabled (spaces, &, ! in Windows paths).
export function batch(file, args, options) {
  const env = { ...options.env };
  const command = [file, ...args].map((value, i) => {
    if (/["\r\n\0]/.test(value)) throw Error("Invalid Windows argument");
    env["HH_BATCH_" + i] = value;
    return '"%HH_BATCH_' + i + '%"';
  }).join(" ");
  return execFileSync("cmd.exe", ["/d", "/v:off", "/s", "/c", '"' + command + '"'],
    { ...options, env, windowsVerbatimArguments: true });
}

export function launch(file, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env, detached: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("spawn", () => { child.unref(); resolve(); });
  });
}

export async function ensureDocker(run, env, phase) {
  phase("Checking Docker Desktop (Linux containers)");
  const engine = () => {
    try { return run("docker", ["info", "--format", "{{.OSType}}"], {}, 6000); }
    catch { return ""; }
  };
  let os = engine();
  if (!os) {
    phase("Starting Docker Desktop");
    const exe = [
      env.ProgramFiles && join(env.ProgramFiles, "Docker", "Docker", "Docker Desktop.exe"),
      env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Programs", "DockerDesktop", "Docker Desktop.exe"),
    ].find(path => path && existsSync(path));
    if (exe) await launch(exe, [], env);
    else run("docker", ["desktop", "start"], {}, 180000);
    const deadline = Date.now() + 180000;
    while (!(os = engine()) && Date.now() < deadline) await wait(2500);
  }
  if (os !== "linux") throw Error(os ? "windows-containers" : "docker-timeout");
  run("docker", ["compose", "version"]);
}

async function installTools(sdk, env, phase) {
  phase("Android SDK Command-line Tools are missing");
  if (!process.stdin.isTTY) throw Error("license");
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const reply = await input.question(
      "Read the Android SDK License at https://developer.android.com/studio#command-tools\n" +
      "Do you agree to the license and want to install Google's command-line tools? [y/N] ");
    if (!/^y(es)?$/i.test(reply.trim())) throw Error("license");
  } finally { input.close(); }

  const base = join(sdk, "cmdline-tools");
  const target = join(base, "19.0");
  if (existsSync(target)) throw Error("tools-conflict");
  mkdirSync(base, { recursive: true });
  const temp = mkdtempSync(join(base, ".hh-install-"));
  try {
    phase("Downloading and verifying Android SDK Command-line Tools 19.0");
    const response = await fetch(toolsUrl, { signal: AbortSignal.timeout(600000) });
    if (!response.ok || !response.body) throw Error("download");
    const archive = join(temp, "tools.zip");
    const hash = createHash("sha256");
    await pipeline(response.body, async function* (stream) {
      for await (const chunk of stream) { hash.update(chunk); yield chunk; }
    }, createWriteStream(archive, { flags: "wx" }));
    if (hash.digest("hex") !== toolsHash) throw Error("checksum");
    execFileSync("tar.exe", ["-xf", archive, "-C", temp], { env, timeout: 120000, stdio: "pipe" });
    const extracted = join(temp, "cmdline-tools");
    if (!["sdkmanager", "avdmanager"].every(tool => existsSync(join(extracted, "bin", tool + ".bat")))) {
      throw Error("archive");
    }
    renameSync(extracted, target);
    return join(target, "bin");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function androidPaths(env) {
  const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT || join(env.LOCALAPPDATA, "Android", "Sdk");
  return { sdk, adb: join(sdk, "platform-tools", "adb.exe"), emulator: join(sdk, "emulator", "emulator.exe") };
}

function findTools(sdk) {
  const base = join(sdk, "cmdline-tools");
  if (!existsSync(base)) return;
  const versions = readdirSync(base).filter(v => /^\d+(\.\d+)*$/.test(v))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
  return ["latest", ...versions].map(v => join(base, v, "bin"))
    .find(bin => ["sdkmanager", "avdmanager"].every(tool => existsSync(join(bin, tool + ".bat"))));
}

export function avdNames(output) {
  return output.split(/\r?\n/).map(s => s.trim()).filter(s => /^[\w.-]+$/.test(s));
}

export function chooseAvd(avds, requested) {
  if (requested && !avds.includes(requested)) throw Error("avd");
  if (requested) return requested;
  if (avds.length === 1) return avds[0];
  if (avds.includes(defaultAvd)) return defaultAvd;
  if (avds.length > 1) throw Error("avd");
  return defaultAvd;
}

export async function prepareAndroid({ env, run, phase, active, install = installTools, invoke = batch }) {
  const { sdk, adb, emulator } = androidPaths(env);
  env.ANDROID_HOME = env.ANDROID_SDK_ROOT = sdk;
  env.PATH = [join(sdk, "platform-tools"), join(sdk, "emulator"), env.PATH].join(";");
  const bundledJava = env.ProgramFiles && join(env.ProgramFiles, "Android", "Android Studio", "jbr");
  if (!env.JAVA_HOME && bundledJava && existsSync(join(bundledJava, "bin", "javac.exe"))) env.JAVA_HOME = bundledJava;
  if (env.JAVA_HOME) env.PATH = join(env.JAVA_HOME, "bin") + ";" + env.PATH;
  phase("Checking JDK 17+ and Android SDK");
  const java = run(env.JAVA_HOME ? join(env.JAVA_HOME, "bin", "javac.exe") : "javac.exe", ["-version"]);
  if (Number(java.match(/javac (\d+)/)?.[1] ?? 0) < 17) throw Error("jdk");
  let bin;
  async function packages(missing) {
    if (!missing.length) return;
    bin ??= findTools(sdk) ?? await install(sdk, env, phase);
    phase("Installing " + missing.join(", ") + " (review Android licenses when prompted)");
    invoke(join(bin, "sdkmanager.bat"), ["--sdk_root=" + sdk, "--install", ...missing],
      { env, stdio: "inherit", timeout: 3600000 });
  }
  const required = [
    ["platform-tools", adb], ["emulator", emulator],
    ["platforms;android-36", join(sdk, "platforms", "android-36", "android.jar")],
    ["build-tools;36.0.0", join(sdk, "build-tools", "36.0.0", "aapt2.exe")],
  ];
  await packages(required.filter(([, path]) => !existsSync(path)).map(([name]) => name));
  if (required.some(([, path]) => !existsSync(path))) throw Error("sdk-incomplete");
  if (active()) return;

  const list = () => avdNames(run(emulator, ["-list-avds"]));
  const avds = list();
  const name = chooseAvd(avds, env.HH_AVD);
  if (avds.length) return name;
  if (process.arch !== "x64" || env.PROCESSOR_ARCHITEW6432 === "ARM64") throw Error("abi");
  const system = join(sdk, ...image.split(";"), "system.img");
  if (!existsSync(system)) await packages([image]);
  if (!existsSync(system)) throw Error("image");
  bin ??= findTools(sdk) ?? await install(sdk, env, phase);
  phase("Creating " + name + " (Android 15, API 35)");
  // avdmanager asks whether to customize the hardware profile. Never overwrite an AVD.
  invoke(join(bin, "avdmanager.bat"), ["create", "avd", "-n", name, "-k", image, "-d", "pixel_6"],
    { env, input: "no\r\n", stdio: ["pipe", "inherit", "inherit"], timeout: 120000 });
  if (!list().includes(name)) throw Error("avd-create");
  return name;
}
