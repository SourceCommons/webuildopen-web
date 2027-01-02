/** What the demo translator knows: the demonstration texts, and nothing else. */
export const TRANSLATIONS: ReadonlyArray<{ fr: string; en: string }> = [
	{ fr:"Histoire", en:"History" }, { fr:"Généalogie", en:"Genealogy" },
	{ fr:"Cartographes du monde", en:"Cartographers worldwide" },
	{ fr:"Quels documents utilisez-vous ?", en:"Which documents do you use?" },
	{ fr:"Plusieurs réponses possibles.", en:"Select all that apply." },
	{ fr:"Cartes", en:"Maps" }, { fr:"Registres", en:"Registers" },
	{ fr:"Lire un registre paroissial", en:"Read a parish register" }, { fr:"Archives", en:"Archives" }, { fr:"Photographies", en:"Photographs" },
	{ fr:"Pourquoi ?", en:"Why?" },
	{ fr:"Je compare les sources.", en:"I compare the sources." },
	{ fr:"Il faut garder les noms originaux.", en:"We need to keep the original names." },
	{ fr:"Faible", en:"Low" }, { fr:"Forte", en:"High" },
	{ fr:"Priorité", en:"Priority" }, { fr:"Quel territoire ?", en:"Which area?" },
	{ fr:"Oui", en:"Yes" }, { fr:"Non", en:"No" },
	{ fr: "Carte commune des paroisses", en: "Shared map of parishes" },
	{ fr: "Une seule carte en relief, que chaque projet complète avec ses lieux.", en: "One relief map, which each project completes with its own places." },
	{ fr: "On passe d’une paroisse à sa voisine sans quitter la carte.", en: "You go from one parish to the next without leaving the map." },
	{ fr: "Le relief continue d’une tuile à l’autre, sans marche ni trait.", en: "The relief runs from one tile to the next, with no step or line." },
	{ fr: "Chaque nom a une année de début et une année de fin.", en: "Each name has a first year and a last year." },
	{ fr: "Fait de la généalogie en famille.", en: "Does genealogy with the family." },
	{ fr: "Lit des actes anciens, et écrit en anglais.", en: "Reads old records, and writes in English." },
	{ fr: "Fabrique des cartes en relief.", en: "Makes relief maps." },
	{
		fr: "Le format qui sert à échanger des arbres généalogiques entre logiciels.",
		en: "The format programs use to exchange family trees.",
	},
	{
		fr:
			"GEDCOM est le format qui sert à échanger des arbres généalogiques entre logiciels. " +
			"Son nom vient de l’anglais Genealogical Data Communication. FamilySearch le publie.",
		en:
			"GEDCOM is the format programs use to exchange family trees. " +
			"The name stands for Genealogical Data Communication. FamilySearch publishes it.",
	},
	{
		fr: "Un format qui décrit des lieux et des formes géographiques en JSON.",
		en: "A format that describes places and geographic shapes in JSON.",
	},
	{
		fr:
			"GeoJSON est un format qui décrit des lieux et des formes géographiques en JSON. " +
			"La RFC 7946 le définit depuis août 2016 : https://www.rfc-editor.org/rfc/rfc7946",
		en:
			"GeoJSON is a format that describes places and geographic shapes in JSON. " +
			"RFC 7946 has defined it since August 2016: https://www.rfc-editor.org/rfc/rfc7946",
	},
	{
		fr: "Un arbre généalogique qu’une famille remplit à plusieurs.",
		en: "A family tree that relatives fill in together.",
	},
	{
		fr: "Racines est un arbre généalogique qu’une famille remplit à plusieurs.",
		en: "Racines is a family tree that relatives fill in together.",
	},
	{ fr: "Classer et lire des actes anciens photographiés.", en: "Sort and read photographed old records." },
	{
		fr: "Vieux papiers est un outil pour classer et lire des actes anciens photographiés.",
		en: "Vieux papiers is a tool to sort and read photographed old records.",
	},
	{
		fr: "Fabriquer une carte en relief de son coin de pays.",
		en: "Make a relief map of the place you live in.",
	},
	{
		fr: "Petit Relief sert à fabriquer une carte en relief de son coin de pays.",
		en: "Petit Relief is for making a relief map of the place you live in.",
	},
	{ fr: "Lecteur d’arbres", en: "Tree reader" },
	{ fr: "Ouvre les fichiers de généalogie.", en: "Opens genealogy files." },
	{
		fr: "Le Lecteur d’arbres est un bout de code qui ouvre les fichiers de généalogie.",
		en: "The Tree reader is a piece of code that opens genealogy files.",
	},
	{ fr: "Contours des paroisses", en: "Parish boundaries" },
	{ fr: "Les limites des anciennes paroisses.", en: "The limits of former parishes." },
	{
		fr: "Les Contours des paroisses sont des données qui donnent les limites des anciennes paroisses.",
		en: "Parish boundaries is a dataset that gives the limits of former parishes.",
	},
	{ fr: "Lecteur d’actes", en: "Record reader" },
	{ fr: "Lit l’écriture manuscrite ancienne.", en: "Reads old handwriting." },
	{
		fr: "Le Lecteur d’actes est un modèle qui lit l’écriture manuscrite ancienne.",
		en: "The Record reader is a model that reads old handwriting.",
	},
	{ fr: "Registres anciens transcrits", en: "Transcribed old registers" },
	{
		fr: "Pour apprendre à une IA à lire les vieux actes.",
		en: "To teach an AI to read old records.",
	},
	{
		fr:
			"Les registres anciens transcrits sont un ensemble de 500 pages d’actes manuscrits, " +
			"chacune relue par deux personnes. Ils serviraient à améliorer le [[Lecteur d’actes]] " +
			"utilisé par [[Vieux papiers]].",
		en:
			"Transcribed old registers are a set of 500 pages of handwritten records, " +
			"each checked by two people. They would help improve the [[Record reader]] " +
			"used by [[Vieux papiers]].",
	},
	{ fr: "80 pages relues, offertes par [[Ruth]]", en: "80 checked pages, given by [[Ruth]]" },
	{
		fr: "Relire 420 pages\nChoisir la licence\nTrouver qui s’en occupe",
		en: "Check 420 pages\nChoose the licence\nFind someone to look after it",
	},
	{ fr: "Anciens noms de lieux datés", en: "Dated old place names" },
	{
		fr: "Pour placer un ancêtre ou une ville d’époque.",
		en: "To place an ancestor, or a town as it was back then.",
	},
	{
		fr:
			"Les anciens noms de lieux datés sont une liste de noms d’autrefois, " +
			"avec les années où chacun était en usage.",
		en: "Dated old place names are a list of former names, with the years each one was in use.",
	},
	{
		fr: "Choisir la licence\nTrouver qui s’en occupe",
		en: "Choose the licence\nFind someone to look after it",
	},
	{ fr: "Raccord entre tuiles de relief", en: "Join between relief tiles" },
	{
		fr: "Pour que les montagnes ne se cassent pas au bord des cartes.",
		en: "So that mountains do not break at the edge of a map.",
	},
	{
		fr:
			"Le raccord entre tuiles de relief est un bout de code qui aligne les bords " +
			"de deux morceaux de carte voisins.",
		en: "The join between relief tiles is a piece of code that lines up the edges of two neighbouring map pieces.",
	},
	{
		fr: "J’ai 80 pages déjà relues. Je peux les donner si on garde l’orthographe d’origine.",
		en: "I have 80 pages already checked. I can give them if we keep the original spelling.",
	},
	{
		fr: "D’accord pour garder l’orthographe. On peut en relire 50 de notre côté.",
		en: "Agreed on keeping the spelling. We can check 50 on our side.",
	},
];

/** Proper nouns: identical in every language. */
export const PROPER_NOUNS: ReadonlySet<string> = new Set([
	"Émile", "Ruth", "Atelier Nord", "GEDCOM", "GeoJSON", "Racines", "Vieux papiers", "Petit Relief",
]);
