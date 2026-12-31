/** Licences approved by the Open Source Initiative (opensource.org/licenses), by the names people write. */
const NAMES: Record<string, string> = {
	mit: "MIT", "mit 0": "MIT-0", isc: "ISC", unlicense: "Unlicense", zlib: "zlib", postgresql: "PostgreSQL",
	apache: "Apache", gpl: "GPL", "general public": "GPL", agpl: "AGPL", "affero general public": "AGPL",
	lgpl: "LGPL", "lesser general public": "LGPL", mpl: "MPL", "mozilla public": "MPL", epl: "EPL", "eclipse public": "EPL",
	eupl: "EUPL", "european union public": "EUPL", osl: "OSL", artistic: "Artistic", cecill: "CeCILL",
	ofl: "OFL", "sil open font": "OFL", boost: "Boost",
	bsd: "BSD", "0bsd": "0BSD", "bsd zero clause": "0BSD", "bsd 2 clause": "BSD 2-Clause", "bsd 3 clause": "BSD 3-Clause",
};

/** The approved versions. Apache 1.0 or CeCILL 2.0, for example, are not. */
const VERSIONS: Record<string, string[]> = {
	GPL: ["2.0", "3.0"], LGPL: ["2.0", "2.1", "3.0"], AGPL: ["3.0"], Apache: ["1.1", "2.0"], MPL: ["1.0", "1.1", "2.0"],
	EPL: ["1.0", "2.0"], EUPL: ["1.1", "1.2"], OSL: ["1.0", "2.0", "2.1", "3.0"], Artistic: ["1.0", "2.0"], CeCILL: ["2.1"],
	OFL: ["1.1"], Boost: ["1.0"],
};

/**
 * The short name of an open source licence. Null for any other one, and for a
 * text that says more than one licence: the label promises, so it never guesses.
 */
export function openSourceLicense(license: string | null | undefined): string | null {
	const words = (license ?? "").toLowerCase()
		.replace(/\+$/, "").replace(/[^a-z0-9.]+/g, " ").replace(/(?<=gpl|\b)v(?=\d)/g, " ")
		.replace(/\bbsl 1\.0\b/, "boost 1.0")
		.replace(/\b(?:the|gnu|licen[cs]e|version|software|new|revised|simplified|only|or|later)\b/g, " ")
		.replace(/\s+/g, " ").trim();
	const [, name = "", version] = /^(.*?)(?: (\d+(?:\.\d+)*))?$/.exec(words) ?? [];
	const exact = NAMES[words];
	if (exact) return exact;
	const known = NAMES[name] ?? "";
	const full = version && /^\d$/.test(version) ? `${version}.0` : version;
	return full && VERSIONS[known]?.includes(full) ? `${known} ${full}` : null;
}
