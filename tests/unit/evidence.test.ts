import { describe, expect, it } from "vitest";
import { differingLicense, openSourceLicense } from "~/lib/domain/licenses";
import type { Use } from "~/lib/domain/types";
import { licenseText } from "~/lib/i18n/messages";
import { evidenceText, proofText } from "~/lib/views/present";

const use = (domain: string | null): Use => ({ by: "ruth", at: "2026-12-02T10:00:00Z", messageId: null, domain });

describe("open source", () => {
	it.each([
		["MIT", "MIT"], ["GPL", "GPL"], ["The MIT License", "MIT"], ["Apache 2.0", "Apache 2.0"], ["Apache-2.0", "Apache 2.0"], ["Apache License, Version 2.0", "Apache 2.0"],
		["GPL-3.0", "GPL 3.0"], ["GPLv3", "GPL 3.0"], ["GPL-3.0-or-later", "GPL 3.0"], ["AGPL-3.0-only", "AGPL 3.0"],
		["GNU Affero General Public License v3.0", "AGPL 3.0"], ["GNU Lesser General Public License v2.1", "LGPL 2.1"],
		["Mozilla Public License 2.0", "MPL 2.0"], ["BSD 3-Clause \"New\" or \"Revised\" License", "BSD 3-Clause"], ["BSD-2-Clause", "BSD 2-Clause"],
		["EUPL-1.2", "EUPL 1.2"], ["CeCILL-2.1", "CeCILL 2.1"], ["BSL-1.0", "Boost 1.0"], ["The Unlicense", "Unlicense"], ["MIT-0", "MIT-0"], ["SIL Open Font License 1.1", "OFL 1.1"],
	])("%s is one", (license, name) => expect(openSourceLicense(license)).toBe(name));

	it.each([
		"PolyForm Noncommercial License 1.0.0", "CC BY-NC 4.0", "CC BY 4.0", "Business Source License 1.1", "BSL 1.1", "BUSL-1.1", "SSPL-1.0",
		"MIT + Commons Clause", "MIT and CC BY-NC 4.0", "Not open source", "Open source", "GNU Free Documentation License", "GPL 9.9", "MIT 4", "Apache 1.0", "CeCILL 2.0", "AGPL-1.0", "Elastic License 2.0", "", null, undefined,
	])("%s is not said to be one", (license) => expect(openSourceLicense(license)).toBeNull());

	it("is said on the page with the full name of the licence", () => {
		expect(licenseText("fr", "GPL-3.0")).toBe("open source (GPL-3.0)");
		expect(licenseText("en", "CC BY-NC 4.0")).toBe("CC BY-NC 4.0");
	});
});

describe("a licence that differs from GitHub", () => {
	it.each([
		["GPL-3.0", "AGPL-3.0", "AGPL-3.0"], ["MIT", "Apache-2.0", "Apache-2.0"], ["GPL-2.0", "GPL-3.0", "GPL-3.0"],
		["GPL-3.0-or-later", "GPL-2.0", "GPL-2.0"], ["LGPL-2.1", "GPL-2.0", "GPL-2.0"],
	])("%s on the page and %s on GitHub are told apart", (typed, github, shown) => expect(differingLicense(typed, github)).toBe(shown));

	it.each([
		["MIT", "MIT"], ["The MIT License", "MIT"], ["GNU Affero General Public License v3.0", "AGPL-3.0"], ["GPL", "GPL-3.0"],
		["Apache 2.0", "Apache-2.0"], ["BSD", "BSD-3-Clause"], ["GPL-2.0-or-later", "GPL-3.0"], ["GPL-3.0", "GPL-2.0+"],
		["CC BY 4.0", "MIT"], ["MIT OR Apache-2.0", "MIT"], ["MIT", null], [null, "MIT"], ["", "MIT"], ["MIT", "NOASSERTION"],
	])("%s on the page and %s on GitHub raise nothing", (typed, github) => expect(differingLicense(typed, github)).toBeNull());
});

describe("what helps to choose", () => {
	it("a list says who uses a page, then its licence", () => {
		expect(evidenceText("fr", { reuse: [], projects: 2, people: 1, license: "GNU Affero General Public License v3.0" }))
			.toBe("utilisé par 2 projets et 1 personne · open source (AGPL 3.0)");
		expect(evidenceText("en", { reuse: [], projects: 0, people: 3, license: "CC BY-NC 4.0" })).toBe("used by 3 people · CC BY-NC 4.0");
		expect(evidenceText("fr", { reuse: [], projects: 0, people: 0, license: null })).toBe("");
		expect(evidenceText("fr", null)).toBe("");
	});

	it("a page names the organisations that agreed to be shown, once each", () => {
		expect(proofText("fr", 0, [])).toBeNull();
		expect(proofText("fr", 0, [use(null)])).toBe("Utilisé par 1 personne");
		expect(proofText("fr", 0, [use("example.org")])).toBe("Utilisé par 1 personne chez example.org");
		expect(proofText("fr", 1, [use("example.org"), use("example.org"), use(null)])).toBe("Utilisé par 1 projet et 3 personnes, dont example.org");
		expect(proofText("en", 0, ["a.org", "b.org", "c.org", "d.org"].map(use))).toBe("Used by 4 people, including a.org, b.org, and c.org");
	});
});
