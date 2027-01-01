/**
 * Demonstration data. Projects, resources and people are invented; GEDCOM and
 * GeoJSON are real standards, described from their official sites.
 *
 * Each text is stored once, in the language its author wrote it in. The other
 * language comes from translations.ts, through the demo translator.
 */
import type { Space, Item, ItemFields, Link, Message, Profile, WritingLang } from "~/lib/domain/types";

export type SeedItem = Omit<Item, "text"> & {
	lang: WritingLang;
	fields: Pick<ItemFields, "title" | "summary"> & Partial<ItemFields>;
};

export type SeedMessage = Omit<Message, "text"> & { lang: WritingLang; text: string };

export const SPACES: Omit<Space, "uses" | "members" | "efforts">[] = [
	{
		id: "genealogy",
		slugs: { fr: "genealogy", en: "genealogy" },
		names: { fr: "genealogy", en: "genealogy" }, aliases: ["Généalogie"],
		summaries: {
			fr: "Retrouver ses ancêtres, relier les arbres généalogiques et raconter la vie des familles.",
			en: "Finding your ancestors, connecting family trees and telling the stories of families.",
		},
	},
	{
		id: "maps", slugs: { fr: "cartes", en: "maps" }, names: { fr: "Cartes", en: "Maps" }, backdrop: "demo",
		summaries: { fr: "Dessiner, mesurer et raconter les lieux.", en: "Drawing, measuring and telling the story of places." },
	},
	// Nobody asked for anything here yet: these two are topics.
	{ id: "hiking", slugs: { fr: "randonnee", en: "hiking" }, names: { fr: "Randonnée", en: "Hiking" } },
	{ id: "3d-printing", slugs: { fr: "impression-3d", en: "3d-printing" }, names: { fr: "Impression 3D", en: "3D printing" } },
];

export const PROFILES: Profile[] = [
	{ id: "emile", name: "Émile", itemId: "emile", hasPhoto: false, photoVersion: null, drawing: null, ownDrawing: 21 },
	{ id: "ruth", name: "Ruth", itemId: "ruth", hasPhoto: false, photoVersion: null, drawing: null, ownDrawing: 1485 },
	{ id: "atelier-nord", name: "Atelier Nord", itemId: "atelier-nord", hasPhoto: false, photoVersion: null, drawing: null, ownDrawing: 388 },
];

/** The two people a visitor can sign in as. */
export const DEMO_ACCOUNTS = ["emile", "ruth"] as const;

const same = (slug: string) => ({ fr: slug, en: slug });

export const ITEMS: SeedItem[] = [
	{
		id: "emile", type: "person", isMissing: false, url: null, license: null,
		spaces: ["genealogy"], createdBy: "emile", createdAt: "2026-12-01T09:00:00Z",
		slugs: same("emile"), lang: "fr",
		fields: { title: "Émile", summary: "Fait de la généalogie en famille." },
	},
	{
		id: "ruth", type: "person", isMissing: false, url: null, license: null,
		spaces: ["genealogy"], createdBy: "ruth", createdAt: "2026-12-01T10:00:00Z",
		slugs: same("ruth"), lang: "en",
		fields: { title: "Ruth", summary: "Reads old records, and writes in English." },
	},
	{
		id: "atelier-nord", type: "organization", isMissing: false, url: null, license: null,
		spaces: ["maps"], createdBy: "atelier-nord", createdAt: "2026-12-01T11:00:00Z",
		slugs: same("atelier-nord"), lang: "fr",
		fields: { title: "Atelier Nord", summary: "Fabrique des cartes en relief." },
	},
	{
		id: "gedcom", type: "standard", isMissing: false, url: "https://gedcom.io/", license: null,
		spaces: [], createdBy: "emile", createdAt: "2026-12-02T09:00:00Z",
		slugs: same("gedcom"), lang: "fr",
		fields: {
			title: "GEDCOM",
			summary: "Le format qui sert à échanger des arbres généalogiques entre logiciels.",
			body:
				"GEDCOM est le format qui sert à échanger des arbres généalogiques entre logiciels. " +
				"Son nom vient de l’anglais Genealogical Data Communication. FamilySearch le publie.",
		},
	},
	{
		id: "geojson", type: "standard", isMissing: false, url: "https://geojson.org/", license: null,
		spaces: [], createdBy: "atelier-nord", createdAt: "2026-12-02T10:00:00Z",
		slugs: same("geojson"), lang: "fr",
		fields: {
			title: "GeoJSON",
			summary: "Un format qui décrit des lieux et des formes géographiques en JSON.",
			body:
				"GeoJSON est un format qui décrit des lieux et des formes géographiques en JSON. " +
				"La RFC 7946 le définit depuis août 2016 : https://www.rfc-editor.org/rfc/rfc7946",
		},
	},
	{
		id: "racines", type: "project", isMissing: false, url: "https://example.org/racines", license: null,
		spaces: ["genealogy"], createdBy: "emile", createdAt: "2026-12-03T09:00:00Z",
		slugs: same("racines"), lang: "fr",
		fields: {
			title: "Racines",
			summary: "Un arbre généalogique qu’une famille remplit à plusieurs.",
			body: "Racines est un arbre généalogique qu’une famille remplit à plusieurs.",
		},
	},
	{
		id: "vieux-papiers", type: "project", isMissing: false,
		url: "https://example.org/vieux-papiers", license: null,
		spaces: ["genealogy"], createdBy: "ruth", createdAt: "2026-12-03T10:00:00Z",
		slugs: same("vieux-papiers"), lang: "en",
		fields: {
			title: "Vieux papiers",
			summary: "Sort and read photographed old records.",
			body: "Vieux papiers is a tool to sort and read photographed old records.",
		},
	},
	{
		id: "petit-relief", type: "project", isMissing: false,
		url: "https://example.org/petit-relief", license: null,
		spaces: ["maps", "hiking", "3d-printing"], createdBy: "atelier-nord", createdAt: "2026-12-03T11:00:00Z",
		slugs: same("petit-relief"), lang: "fr",
		fields: {
			title: "Petit Relief",
			summary: "Fabriquer une carte en relief de son coin de pays.",
			body: "Petit Relief sert à fabriquer une carte en relief de son coin de pays.",
		},
	},
	{
		id: "tree-reader", type: "code", isMissing: false,
		url: "https://example.org/lecteur-d-arbres", license: null,
		spaces: ["genealogy"], createdBy: "emile", createdAt: "2026-12-05T09:00:00Z",
		slugs: { fr: "lecteur-d-arbres", en: "tree-reader" }, lang: "fr",
		fields: {
			title: "Lecteur d’arbres",
			summary: "Ouvre les fichiers de généalogie.",
			body: "Le Lecteur d’arbres est un bout de code qui ouvre les fichiers de généalogie.",
		},
	},
	{
		id: "parish-boundaries", type: "data", isMissing: false,
		url: "https://example.org/contours-des-paroisses", license: null,
		spaces: ["genealogy", "maps"], createdBy: "atelier-nord", createdAt: "2026-12-05T10:00:00Z",
		slugs: { fr: "contours-des-paroisses", en: "parish-boundaries" }, lang: "fr",
		fields: {
			title: "Contours des paroisses",
			summary: "Les limites des anciennes paroisses.",
			body: "Les Contours des paroisses sont des données qui donnent les limites des anciennes paroisses.",
		},
	},
	{
		id: "record-reader", type: "model", isMissing: false,
		url: "https://example.org/lecteur-d-actes", license: null,
		spaces: ["genealogy"], createdBy: "ruth", createdAt: "2026-12-05T11:00:00Z",
		slugs: { fr: "lecteur-d-actes", en: "record-reader" }, lang: "en",
		fields: {
			title: "Record reader",
			summary: "Reads old handwriting.",
			body: "The Record reader is a model that reads old handwriting.",
		},
	},
	{
		id: "transcribed-registers", type: "data", isMissing: true, url: null, license: null,
		spaces: ["genealogy"], createdBy: "emile", createdAt: "2026-12-10T09:00:00Z",
		slugs: { fr: "registres-anciens-transcrits", en: "transcribed-old-registers" }, lang: "fr",
		fields: {
			title: "Registres anciens transcrits",
			summary: "Pour apprendre à une IA à lire les vieux actes.",
			body:
				"Les registres anciens transcrits sont un ensemble de 500 pages d’actes manuscrits, " +
				"chacune relue par deux personnes. Ils serviraient à améliorer le [[Lecteur d’actes]] " +
				"utilisé par [[Vieux papiers]].",
			already: "80 pages relues, offertes par [[Ruth]]",
			todo: "Relire 420 pages\nChoisir la licence\nTrouver qui s’en occupe",
		},
	},
	{
		id: "dated-place-names", type: "data", isMissing: true, url: null, license: null,
		spaces: ["genealogy", "maps"], createdBy: "emile", createdAt: "2026-12-11T09:00:00Z",
		slugs: { fr: "anciens-noms-de-lieux-dates", en: "dated-old-place-names" }, lang: "fr",
		fields: {
			title: "Anciens noms de lieux datés",
			summary: "Pour placer un ancêtre ou une ville d’époque.",
			body:
				"Les anciens noms de lieux datés sont une liste de noms d’autrefois, " +
				"avec les années où chacun était en usage.",
			todo: "Choisir la licence\nTrouver qui s’en occupe",
		},
	},
	{
		id: "relief-tile-join", type: "code", isMissing: true, url: null, license: null,
		spaces: ["maps"], createdBy: "atelier-nord", createdAt: "2026-12-12T09:00:00Z",
		slugs: { fr: "raccord-entre-tuiles-de-relief", en: "join-between-relief-tiles" }, lang: "fr",
		fields: {
			title: "Raccord entre tuiles de relief",
			summary: "Pour que les montagnes ne se cassent pas au bord des cartes.",
			body:
				"Le raccord entre tuiles de relief est un bout de code qui aligne les bords " +
				"de deux morceaux de carte voisins.",
			todo: "Choisir la licence\nTrouver qui s’en occupe",
		},
	},
	{
		id: "shared-old-map", type: "code", isMissing: true, stage: "build", url: null, license: null,
		spaces: ["maps"], createdBy: "atelier-nord", createdAt: "2026-12-08T09:00:00Z",
		slugs: { fr: "carte-commune-des-paroisses", en: "shared-map-of-parishes" }, lang: "fr",
		fields: {
			title: "Carte commune des paroisses",
			summary: "Une seule carte en relief, que chaque projet complète avec ses lieux.",
			goal: "On passe d’une paroisse à sa voisine sans quitter la carte.",
			todo: "Relier les reliefs de deux régions\nAfficher les familles de chaque paroisse",
		},
	},
];

/** The group builds of the demo, and who opened them. */
export const BUILDS = [{ item: "shared-old-map", by: "atelier-nord", at: "2026-12-16T09:00:00Z" }];

type SeedLink = [from: string, verb: Link["verb"], to: string, by: string, at: string];

const LINK_ROWS: SeedLink[] = [
	["racines", "maintained_by", "emile", "emile", "2026-12-03T09:05:00Z"],
	["vieux-papiers", "maintained_by", "ruth", "ruth", "2026-12-03T10:05:00Z"],
	["petit-relief", "maintained_by", "atelier-nord", "atelier-nord", "2026-12-03T11:05:00Z"],
	["tree-reader", "follows", "gedcom", "emile", "2026-12-05T09:05:00Z"],
	["parish-boundaries", "follows", "geojson", "atelier-nord", "2026-12-05T10:05:00Z"],
	["racines", "uses", "tree-reader", "emile", "2026-12-06T09:00:00Z"],
	["vieux-papiers", "uses", "tree-reader", "ruth", "2026-12-06T10:00:00Z"],
	["racines", "uses", "parish-boundaries", "emile", "2026-12-06T09:10:00Z"],
	["petit-relief", "uses", "parish-boundaries", "atelier-nord", "2026-12-06T11:00:00Z"],
	["vieux-papiers", "uses", "record-reader", "ruth", "2026-12-06T10:10:00Z"],
	["racines", "needs", "transcribed-registers", "emile", "2026-12-10T09:05:00Z"],
	["vieux-papiers", "needs", "transcribed-registers", "ruth", "2026-12-14T10:00:00Z"],
	["racines", "needs", "dated-place-names", "emile", "2026-12-11T09:05:00Z"],
	["vieux-papiers", "needs", "dated-place-names", "ruth", "2026-12-14T10:10:00Z"],
	["petit-relief", "needs", "dated-place-names", "atelier-nord", "2026-12-15T11:00:00Z"],
	["petit-relief", "needs", "relief-tile-join", "atelier-nord", "2026-12-12T09:05:00Z"],
	["petit-relief", "needs", "shared-old-map", "atelier-nord", "2026-12-08T09:05:00Z"],
	["racines", "needs", "shared-old-map", "emile", "2026-12-13T09:00:00Z"],
	["shared-old-map", "maintained_by", "atelier-nord", "atelier-nord", "2026-12-16T09:00:00Z"],
];

export const LINKS: Link[] = LINK_ROWS.map(([from, verb, to, by, at], index) => ({
	id: `l${index + 1}`, from, verb, to, origin: "declared", by, at,
}));

export const MESSAGES: SeedMessage[] = [
	{
		id: "m1", itemId: "transcribed-registers", by: "ruth", at: "2026-12-27T15:00:00Z", lang: "en",
		text: "I have 80 pages already checked. I can give them if we keep the original spelling.",
	},
	{
		id: "m2", itemId: "transcribed-registers", by: "emile", at: "2026-12-28T08:00:00Z", lang: "fr",
		text: "D’accord pour garder l’orthographe. On peut en relire 50 de notre côté.",
	},
];
