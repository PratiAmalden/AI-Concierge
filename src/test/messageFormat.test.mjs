import assert from "node:assert/strict";
import test from "node:test";
import { normalizeMessage, parseBlocks, parseInline } from "../../public/format.js";

const links = (text) => parseInline(text).flatMap((t) => (t.type === "bold" ? t.children : [t])).filter((t) => t.type === "link");

test("renders bullet lines as a list instead of one paragraph", () => {
	const blocks = parseBlocks("You need:\n\n- Be over 18\n- Live near a region\n- Have a computer");
	assert.deepEqual(blocks.map((b) => b.type), ["paragraph", "unordered"]);
	assert.equal(blocks[1].items.length, 3);
});

test("supports numbered steps and inline bullet characters", () => {
	assert.deepEqual(parseBlocks("1. Register\n2) Start").map((b) => b.type), ["ordered"]);
	assert.equal(parseBlocks("Options • A • B • C").at(-1).items.length, 3);
});

test("makes markdown, bare, bold-wrapped and scheme-less links clickable", () => {
	assert.equal(links("[Apply](https://course1.codeyourfuture.io/sign-up)")[0].href, "https://course1.codeyourfuture.io/sign-up");
	assert.equal(links("See https://curriculum.codeyourfuture.io/itp/.")[0].href, "https://curriculum.codeyourfuture.io/itp/");
	assert.equal(links("Use **https://itd.codeyourfuture.io/**")[0].href, "https://itd.codeyourfuture.io/");
	assert.equal(links("Register at codeyourfuture.io today")[0].href, "https://codeyourfuture.io/");
	assert.equal(links("Mail westmidlands@codeyourfuture.io")[0].href, "mailto:westmidlands@codeyourfuture.io");
});

test("keeps sentence punctuation and brackets out of URLs", () => {
	assert.equal(links("(see https://codeyourfuture.io/regions/)")[0].href, "https://codeyourfuture.io/regions/");
	assert.equal(links("Go to https://signposts.codeyourfuture.io/, then ask.")[0].label, "https://signposts.codeyourfuture.io/");
});

test("never creates links for unsafe schemes", () => {
	assert.equal(links("[x](javascript:alert(1)) and javascript:alert(1)").length, 0);
	assert.equal(links("[x](data:text/html,hi)").length, 0);
});

test("collapses runs of blank lines", () => {
	assert.equal(normalizeMessage("a\n\n\n\nb"), "a\n\nb");
});
