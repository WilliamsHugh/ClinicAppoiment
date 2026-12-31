import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { androidPaths, avdNames, batch, chooseAvd, ensureDocker, prepareAndroid } from "./demo/windows.mjs";

const image = "system-images;android-35;google_apis;x86_64";
const avd = "HealthHuman_API_35";
function touch(file) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "");
}

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), "hh SDK & tools-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { PATH: "bin", LOCALAPPDATA: dir, JAVA_HOME: join(dir, "jdk") };
  const { sdk, adb, emulator } = androidPaths(env);
  const bin = join(sdk, "cmdline-tools", "19.0", "bin");
  const files = {
    "platform-tools": adb, emulator,
    "platforms;android-36": join(sdk, "platforms", "android-36", "android.jar"),
    "build-tools;36.0.0": join(sdk, "build-tools", "36.0.0", "aapt2.exe"),
    [image]: join(sdk, ...image.split(";"), "system.img"),
  };
  const calls = [];
  const devices = [];
  const options = {
    env, phase() {}, active: () => undefined,
    run(file, args) {
      if (file === join(env.JAVA_HOME, "bin", "javac.exe")) return "javac 17.0.5";
      assert.equal(file, emulator);
      assert.deepEqual(args, ["-list-avds"]);
      return devices.join("\r\n");
    },
    async install(root) {
      assert.equal(root, sdk);
      calls.push("install");
      touch(join(bin, "sdkmanager.bat"));
      touch(join(bin, "avdmanager.bat"));
      return bin;
    },
    invoke(file, args, opts) {
      assert.equal(dirname(file), bin);
      calls.push(basename(file));
      if (basename(file) === "sdkmanager.bat") {
        assert.equal(opts.stdio, "inherit");
        assert.deepEqual(args.slice(0, 2), ["--sdk_root=" + sdk, "--install"]);
        for (const name of args.slice(2)) touch(files[name]);
      } else {
        assert.equal(opts.input, "no\r\n");
        assert.deepEqual(args, ["create", "avd", "-n", avd, "-k", image, "-d", "pixel_6"]);
        devices.push(avd);
      }
    },
  };
  return { options, calls, devices, files, sdk };
}

test("clean SDK installs missing packages, creates a single AVD and reuses it on the next launch",
  { skip: process.arch !== "x64" }, async t => {
    const { options, calls, sdk } = sandbox(t);
    assert.equal(await prepareAndroid(options), avd);
    assert.equal(options.env.ANDROID_HOME, sdk);
    assert.equal(options.env.ANDROID_SDK_ROOT, sdk);
    assert.deepEqual(calls, ["install", "sdkmanager.bat", "sdkmanager.bat", "avdmanager.bat"]);
    calls.length = 0;
    assert.equal(await prepareAndroid(options), avd);
    assert.deepEqual(calls, []);
  });

test("existing or running emulators do not require downloading the default image", async t => {
  const { options, files, calls, devices } = sandbox(t);
  for (const [name, file] of Object.entries(files)) if (name !== image) touch(file);
  devices.push("Pixel_8");
  assert.equal(await prepareAndroid(options), "Pixel_8");
  devices.push("Pixel_9");
  await assert.rejects(prepareAndroid(options), /avd/);
  options.env.HH_AVD = "Pixel_9";
  assert.equal(await prepareAndroid(options), "Pixel_9");
  options.active = () => "emulator-5554";
  assert.equal(await prepareAndroid(options), undefined);
  assert.deepEqual(calls, []);
});

test("existing SDK tools and system image create a device without downloading anything",
  { skip: process.arch !== "x64" }, async t => {
    const { options, calls, files, sdk } = sandbox(t);
    Object.values(files).forEach(touch);
    await options.install(sdk);
    calls.length = 0;
    assert.equal(await prepareAndroid(options), avd);
    assert.deepEqual(calls, ["avdmanager.bat"]);
  });

test("invalid Java, declined licenses and incomplete installs stop before device creation", async t => {
  const { options, calls } = sandbox(t);
  await assert.rejects(prepareAndroid({ ...options, run: () => "javac 11.0" }), /jdk/);
  await assert.rejects(prepareAndroid({ ...options, install: async () => { throw Error("license"); } }), /license/);
  assert.deepEqual(calls, []);
  await assert.rejects(prepareAndroid({ ...options, invoke() {} }), /sdk-incomplete/);
  assert.deepEqual(calls, ["install"]);
});

test("an explicit SDK takes precedence and device selection ignores diagnostic lines", () => {
  assert.equal(androidPaths({ ANDROID_HOME: "A", ANDROID_SDK_ROOT: "B" }).sdk, "A");
  assert.equal(androidPaths({ ANDROID_SDK_ROOT: "B" }).sdk, "B");
  const names = avdNames("INFO | Android emulator\r\n Pixel_7 \r\n" + avd + "\r\n");
  assert.deepEqual(names, ["Pixel_7", avd]);
  assert.equal(chooseAvd(names), avd);
  assert.equal(chooseAvd(names, "Pixel_7"), "Pixel_7");
  assert.throws(() => chooseAvd(names, "absent"), /avd/);
  assert.throws(() => batch('bad"command.bat', [], { env: {} }), /Invalid Windows argument/);
});

test("Docker Desktop starts on demand, checks Compose and refuses Windows containers", async () => {
  const calls = [];
  const run = (file, args) => {
    assert.equal(file, "docker");
    calls.push(args[0]);
    if (calls.length === 1) throw Error("not running");
    return "linux";
  };
  await ensureDocker(run, {}, () => {});
  assert.deepEqual(calls, ["info", "desktop", "info", "compose"]);
  await assert.rejects(ensureDocker(() => "windows", {}, () => {}), /windows-containers/);
});
