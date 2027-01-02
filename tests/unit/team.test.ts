import { describe, expect, it } from "vitest";
import { teamChange } from "~/lib/domain/team";

const change = (network: string, identifier: string, operation = "contributor") => {
	const form = new FormData();
	for (const [name, value] of Object.entries({ network, identifier, operation })) form.set(name, value);
	return teamChange(form);
};

describe("inviting someone", () => {
	it.each([
		["site", "@Ruth", "site", "ruth"],
		["site", "BlueLupus", "site", "bluelupus"],
		["github", "@Octo-Cat", "github", "octo-cat"],
		["x", "@some_one", "x", "some_one"],
		// A pasted address or an email says more than the ticked logo.
		["site", "https://github.com/octocat", "github", "octocat"],
		["github", "x.com/@some_one/", "x", "some_one"],
		["site", "https://twitter.com/some_one", "x", "some_one"],
		["site", "Ruth@Example.org", "email", "ruth@example.org"],
	])("reads %s %s", (ticked, typed, network, identifier) => {
		expect(change(ticked, typed)).toEqual({ member: null, operation: "contributor", network, identifier });
	});

	it("refuses what names nobody", () => {
		expect(() => change("github", "not a name")).toThrow("error.team.identifier");
		expect(() => change("site", "@")).toThrow("error.team.unknown");
		expect(() => change("site", "ruth", "owner")).toThrow("error.team.owner_handle");
	});
});
