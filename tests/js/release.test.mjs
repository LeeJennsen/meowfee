// A newer Android release: the banner, badge and notification follow these rules.
import assert from "node:assert/strict";
import { js } from "./layers.mjs";

const R = await js("domain/system/release.js");

export const tests = {
  "release tags compare as versions"() {
    assert.equal(R.isNewerRelease("1.25.1", "v1.25.2"), true);
    assert.equal(R.isNewerRelease("1.25.10", "v1.25.9"), false);
    assert.equal(R.isNewerRelease("1.25.2", "1.25.2"), false);
    assert.equal(R.isNewerRelease("0.0.0-dev", "v1.0.0"), true);
    assert.equal(R.isNewerRelease("1.25.2", null), false);
  },
  "offered once newer, until that version is dismissed"() {
    const seen = { installed: "1.25.1", version: "1.25.2", url: "https://meowfee.com/download/meowfee.apk" };
    assert.deepEqual(R.apkNotice(seen), { version: "1.25.2", tag: "v1.25.2", url: seen.url });
    assert.equal(R.apkNotice(seen, "1.25.2"), null);
    assert.equal(R.apkNotice({ ...seen, version: "1.25.3" }, "1.25.2")?.tag, "v1.25.3");
    assert.equal(R.apkNotice({ ...seen, installed: "1.25.2" }), null);
    assert.equal(R.apkNotice(null), null);
  },
};
