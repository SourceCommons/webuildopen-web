import { beforeEach, describe, expect, it } from "vitest";
import { nextStages, stageOf, wasBuild } from "~/lib/domain/stages";
import { createDemoRepository } from "~/lib/repository/demo";
import type { Repository } from "~/lib/repository/types";
import { Session } from "~/lib/session/session";
import { demoTranslator } from "~/lib/translator/demo";
import { stageRights } from "~/lib/views/item-page";
import { journey } from "~/lib/views/journey";
import { wasIn } from "~/lib/views/lists";
import { revisionViews } from "~/lib/views/revisions";

let session: Session;
let repository: Repository;

async function signInAs(user: "emile" | "ruth") {
	await session.setDemo({ ...session.demo, user });
	repository = createDemoRepository(session, demoTranslator);
}

beforeEach(async () => {
	session = await Session.open(new Request("https://site.example/fr"), "a".repeat(40));
	await signInAs("ruth");
});

const load = async (id: string) => (await repository.getItems([id])).get(id)!;
async function stepsOf(id: string) {
	const item = await load(id);
	return journey(item, await revisionViews(repository, "en", await repository.historyOf(id)))
		?.map(({ stage, state, outcome }) => `${stage} ${state}${outcome ? ` ${outcome}` : ""}`);
}
async function rightsOf(id: string, name: "emile" | "ruth") {
	const user = (await repository.profiles([name])).get(name)!;
	return stageRights(await load(id), await repository.linksOf([id]), user, await repository.maintainedItems());
}

describe("the journey of a request", () => {
	it("says where a page stands", async () => {
		expect(await stepsOf("dated-place-names")).toEqual(["request now", "build next", "live next", "closed next"]);
		expect(await stepsOf("shared-old-map")).toEqual(["request done", "build now", "live next", "closed next"]);
		expect(await stepsOf("racines")).toBeUndefined();
		expect(stageOf(await load("racines"))).toBeNull();
	});

	it("goes from a request to a group build, then live, then closed, and opens again", async () => {
		await repository.openBuild("dated-place-names", "fr", "Un lieu se retrouve à toute date.");
		expect(wasBuild(await load("dated-place-names"))).toBe(true);
		await repository.markBuilt("dated-place-names", { url: "https://example.org/names", type: "data", license: null });
		expect(await stepsOf("dated-place-names")).toEqual(["request done", "build done", "live now", "closed next"]);
		expect(nextStages(await load("dated-place-names"))).toEqual(["closed"]);

		await repository.moveStage("dated-place-names", { to: "closed", outcome: "solved" });
		expect(await stepsOf("dated-place-names")).toEqual(["request done", "build done", "live done", "closed now solved"]);
		const closed = await repository.listItems({ stage: "closed" });
		expect(closed.filter(wasIn("builds")).map(({ id }) => id)).toEqual(["dated-place-names"]);
		expect(closed.filter(wasIn("missing"))).toEqual([]);
		expect((await repository.listItems({})).some(({ id }) => id === "dated-place-names")).toBe(false);

		await repository.moveStage("dated-place-names", { to: "open" });
		expect(await stepsOf("dated-place-names")).toEqual(["request done", "build done", "live now", "closed next"]);
	});

	it("keeps a step that was undone in the details only", async () => {
		await repository.openBuild("dated-place-names", "fr", "Un lieu se retrouve à toute date.");
		await repository.moveStage("dated-place-names", { to: "request" });
		expect(await stepsOf("dated-place-names")).toEqual(["request now", "build next", "live next", "closed next"]);
	});

	it("needs two projects, and belongs to the team of the page", async () => {
		await expect(repository.openBuild("relief-tile-join", "fr", "Sans couture.")).rejects.toThrow("error.stage");
		await expect(repository.moveStage("shared-old-map", { to: "closed", outcome: "stopped" })).rejects.toThrow("error.stage.not_yours");
		expect(Object.values(await rightsOf("shared-old-map", "ruth"))).not.toContain(true);
		await signInAs("emile");
		expect(await rightsOf("shared-old-map", "emile")).toMatchObject({ launch: true, close: true, undo: true, open: false, reopen: false });
	});
});
