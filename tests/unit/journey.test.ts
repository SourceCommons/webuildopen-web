import { beforeEach, describe, expect, it } from "vitest";
import { nextStages, stageOf } from "~/lib/domain/stages";
import { tasksOf } from "~/lib/domain/tasks";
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
	return stageRights(await load(id), user);
}

describe("the journey of a request", () => {
	it("says where a page stands", async () => {
		expect(await stepsOf("dated-place-names")).toEqual(["request now", "live next", "closed next"]);
		expect(await stepsOf("shared-old-map")).toEqual(["build now", "closed next"]);
		expect(await stepsOf("racines")).toBeUndefined();
		expect(stageOf(await load("racines"))).toBeNull();
	});

	it("goes from a request to live, then closed, and opens again", async () => {
		await signInAs("emile");
		await repository.markBuilt("dated-place-names", { url: "https://example.org/names", type: "data", license: null });
		expect(await stepsOf("dated-place-names")).toEqual(["request done", "live now", "closed next"]);
		expect(nextStages(await load("dated-place-names"))).toEqual(["closed"]);

		await repository.moveStage("dated-place-names", { to: "closed", outcome: "solved" });
		expect(await stepsOf("dated-place-names")).toEqual(["request done", "live done", "closed now solved"]);
		const closed = await repository.listItems({ stage: "closed" });
		expect(closed.filter(wasIn("missing")).map(({ id }) => id)).toEqual(["dated-place-names"]);
		expect(closed.filter(wasIn("builds"))).toEqual([]);
		expect((await repository.listItems({})).some(({ id }) => id === "dated-place-names")).toBe(false);

		await repository.moveStage("dated-place-names", { to: "open" });
		expect(await stepsOf("dated-place-names")).toEqual(["request done", "live now", "closed next"]);
	});

	it("closes a group build, which belongs to its team", async () => {
		await expect(repository.moveStage("shared-old-map", { to: "closed", outcome: "stopped" })).rejects.toThrow("error.stage.not_yours");
		expect(Object.values(await rightsOf("shared-old-map", "ruth"))).not.toContain(true);
		await signInAs("emile");
		expect(await rightsOf("shared-old-map", "emile")).toEqual({ launch: false, close: true, reopen: false });
		await repository.moveStage("shared-old-map", { to: "closed", outcome: "stopped" });
		expect(await stepsOf("shared-old-map")).toEqual(["build done", "closed now stopped"]);
		const closed = await repository.listItems({ stage: "closed" });
		expect(closed.filter(wasIn("builds")).map(({ id }) => id)).toEqual(["shared-old-map"]);
	});
});

describe("the sections of a group build", () => {
	const sections = async () => (await repository.linksOf(["shared-old-map"])).filter(({ verb }) => verb === "part_of").map(({ from }) => from).toSorted();

	it("are requests, each with its group build, and count once done", async () => {
		await signInAs("emile");
		expect(await sections()).toEqual(["dated-place-names", "relief-tile-join"]);
		expect(await load("shared-old-map")).toMatchObject({ sections: 2, sectionsDone: 0, canArrange: true });
		expect((await load("relief-tile-join")).buildId).toBe("shared-old-map");
		await repository.moveStage("relief-tile-join", { to: "closed", outcome: "solved" });
		expect(await load("shared-old-map")).toMatchObject({ sections: 2, sectionsDone: 1 });
	});

	it("count a request closed without a solution apart from the solved ones", async () => {
		await signInAs("emile");
		const tally = async () => {
			const { sectionsDone, sectionsClosed } = await load("shared-old-map");
			return [sectionsDone, sectionsClosed];
		};
		expect(await tally()).toEqual([0, 0]);
		await repository.moveStage("dated-place-names", { to: "closed", outcome: "stopped" });
		expect(await tally()).toEqual([0, 1]);
		await repository.moveStage("relief-tile-join", { to: "closed", outcome: "solved" });
		expect(await tally()).toEqual([1, 1]);
		await repository.moveStage("dated-place-names", { to: "open" });
		await repository.moveStage("dated-place-names", { to: "closed", outcome: "moved", url: "https://example.org/elsewhere" });
		expect(await tally()).toEqual([1, 1]);
		await repository.moveStage("dated-place-names", { to: "open" });
		await repository.moveStage("dated-place-names", { to: "closed", outcome: "solved" });
		expect(await tally()).toEqual([2, 0]);
	});

	it("belong to the team of the group build", async () => {
		const [link] = (await repository.linksOf(["relief-tile-join"])).filter(({ verb }) => verb === "part_of");
		await expect(repository.removeLink(link!.id, "part_of")).rejects.toThrow("error.link.gone");
		await expect(repository.checkTask("dated-place-names", { place: 0, label: "Choisir la licence", done: true })).rejects.toThrow("error.edit.not_yours");
		await signInAs("emile");
		await expect(repository.addLink({ from: "relief-tile-join", verb: "part_of", to: "shared-old-map", origin: "declared" })).rejects.toThrow("error.link.duplicate");
		await repository.removeLink(link!.id, "part_of");
		expect(await sections()).toEqual(["dated-place-names"]);
		expect((await load("relief-tile-join")).buildId).toBeUndefined();
	});

	it("keep the ticked tasks, and refuse a list that changed", async () => {
		await signInAs("emile");
		const todo = (await load("dated-place-names")).text.original.todo;
		const first = tasksOf(todo)![0]!;
		await repository.checkTask("dated-place-names", { ...first, done: true });
		const after = tasksOf((await load("dated-place-names")).text.original.todo)!;
		expect(after.map(({ done }) => done)).toEqual([true, false]);
		await expect(repository.checkTask("dated-place-names", { place: first.place, label: "Autre chose", done: true })).rejects.toThrow("error.task.changed");
	});
});

describe("a solution", () => {
	it("is linked in one gesture, with no message, and shows in the history", async () => {
		const before = (await repository.messagesOf("relief-tile-join")).length;
		await repository.addLink({ from: "tree-reader", verb: "solves", to: "relief-tile-join", origin: "declared" });
		expect((await load("relief-tile-join")).solutions).toEqual(["tree-reader"]);
		expect((await repository.messagesOf("relief-tile-join")).length).toBe(before);
		const [latest] = await revisionViews(repository, "en", await repository.historyOf("relief-tile-join"));
		expect(latest).toMatchObject({ kind: "linked" });
	});
});
