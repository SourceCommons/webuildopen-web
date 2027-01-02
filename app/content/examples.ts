import type { Lang } from "~/lib/domain/types";

export interface Example {
	/** In public/examples. */
	picture: string;
	title: string;
	summary?: string;
	prompt?: string;
	files?: string[];
	topics: string[];
	/** Reviewed by verified experts, as Pro does. */
	pro: boolean;
	/** Every number of stars that was given. */
	stars: number[];
	reviews: { name: string; drawing: number; field?: string; stars: number; text: string }[];
}

/**
 * Invented examples, with invented names. They show what the two pages are for: they are not in the
 * database, in no total, and search engines are asked not to show them.
 */
export const EXAMPLES: Record<"prompts" | "projects", Record<Lang, Example[]>> = {
	prompts: {
		fr: [
			{
				picture: "register", title: "Transcrire un registre paroissial de 1742", topics: ["Q47307", "Q309"], pro: true,
				prompt: "Voici la photo d’une page de registre paroissial.\nTranscris chaque acte ligne par ligne, avec l’orthographe d’origine.\nÉcris [illisible] quand tu hésites, sans deviner.\nTermine par un tableau : date, nom, rôle, lien de parenté.",
				files: ["registre-1742.jpg", "transcription-modele.csv"], stars: [5, 5, 5, 5, 4, 5, 4],
				reviews: [
					{ name: "Maud Kerlessi", drawing: 1043, field: "Paléographie", stars: 5, text: "Garder [illisible] évite d’inventer des ancêtres. Ajoutez la liste des abréviations courantes, comme « bap. » et « inh. »." },
					{ name: "Tibor Vallès", drawing: 286, field: "Généalogie", stars: 4, text: "Le tableau final s’importe tel quel dans un arbre. Demandez aussi la cote du registre pour pouvoir retrouver l’acte." },
					{ name: "Inès Cormorand", drawing: 627, field: "Archives", stars: 5, text: "Sur dix pages d’essai, il restait deux dates à corriger." },
				],
			},
			{
				picture: "level", title: "Équilibrer la difficulté d’un niveau", topics: ["Q7889"], pro: false,
				prompt: "Tu conçois des jeux de plateforme.\nLis la carte du niveau et relève chaque saut, chaque ennemi et chaque point de reprise.\nNote la difficulté de 1 à 10 tout au long du niveau.\nPropose trois changements pour laisser souffler avant le boss.",
				files: ["niveau-3.json"], stars: [5, 4, 4, 5, 3, 5, 4, 5, 4, 2, 5, 4],
				reviews: [
					{ name: "Nour Belvaux", drawing: 412, stars: 5, text: "Essayé sur mon niveau de glace : le pic tombe exactement là où mes testeurs abandonnaient." },
					{ name: "Sacha Orvan", drawing: 1290, stars: 4, text: "Précisez la vitesse du personnage, sinon l’IA juge mal la longueur des sauts." },
					{ name: "Lou Tamaris", drawing: 154, stars: 4, text: "Les trois changements proposés étaient faciles à tester le soir même." },
				],
			},
		],
		en: [
			{
				picture: "register", title: "Transcribe a parish register from 1742", topics: ["Q47307", "Q309"], pro: true,
				prompt: "Here is a photo of a page from a parish register.\nTranscribe each entry line by line and keep the original spelling.\nWrite [illegible] when you hesitate, and never guess.\nEnd with a table: date, name, role, family tie.",
				files: ["register-1742.jpg", "sample-transcription.csv"], stars: [5, 5, 5, 5, 4, 5, 4],
				reviews: [
					{ name: "Maud Kerlessi", drawing: 1043, field: "Palaeography", stars: 5, text: "Keeping [illegible] avoids making up ancestors. Add the list of common abbreviations, such as “bap.” and “bur.”." },
					{ name: "Tibor Vallès", drawing: 286, field: "Genealogy", stars: 4, text: "The final table goes straight into a family tree. Ask for the reference of the register too, so that the entry can be found again." },
					{ name: "Inès Cormorand", drawing: 627, field: "Archives", stars: 5, text: "Over ten test pages, two dates were left to correct." },
				],
			},
			{
				picture: "level", title: "Balance the difficulty of a level", topics: ["Q7889"], pro: false,
				prompt: "You design platform games.\nRead the map of the level and list every jump, enemy and checkpoint.\nRate the difficulty from 1 to 10 all along the level.\nSuggest three changes that let the player breathe before the boss.",
				files: ["level-3.json"], stars: [5, 4, 4, 5, 3, 5, 4, 5, 4, 2, 5, 4],
				reviews: [
					{ name: "Nour Belvaux", drawing: 412, stars: 5, text: "Tried on my ice level: the peak falls exactly where my testers gave up." },
					{ name: "Sacha Orvan", drawing: 1290, stars: 4, text: "Give the speed of the character, or the AI misjudges how far the jumps go." },
					{ name: "Lou Tamaris", drawing: 154, stars: 4, text: "The three suggested changes were easy to test the same evening." },
				],
			},
		],
	},
	projects: {
		fr: [
			{
				picture: "island", title: "Phare Ouest", summary: "Un jeu d’exploration où la lumière du phare dévoile l’île.", topics: ["Q7889", "Q735"], pro: true,
				stars: [5, 4, 5, 5, 4, 5],
				reviews: [
					{ name: "Alma Viremont", drawing: 873, field: "Conception de niveaux", stars: 5, text: "Le faisceau guide le joueur sans une seule flèche à l’écran. Élargissez-le dans la grotte, où l’on perd le chemin." },
					{ name: "Oscar Lindevall", drawing: 1108, field: "Accessibilité", stars: 4, text: "L’île reste lisible en niveaux de gris. Il manque un réglage pour ralentir la rotation de la lumière." },
					{ name: "Maïa Soubeyre", drawing: 39, field: "Direction artistique", stars: 5, text: "Le contraste entre la nuit et le jour donne tout de suite envie d’avancer." },
				],
			},
			{
				picture: "fan", title: "Éventail", summary: "Cinq générations d’ancêtres sur une seule page, avec les branches à compléter.", topics: ["Q47307", "Q451553"], pro: false,
				stars: [5, 5, 4, 3, 5, 4, 5, 5, 4],
				reviews: [
					{ name: "Jeanne Albarède", drawing: 704, stars: 5, text: "Ma tante a retrouvé deux cousines en regardant les cases vides." },
					{ name: "Youri Pascaline", drawing: 211, stars: 3, text: "Très beau à imprimer, mais les noms composés sont coupés dans la dernière génération." },
					{ name: "Camille Ostrand", drawing: 1187, stars: 5, text: "L’import de mon arbre a fonctionné du premier coup." },
				],
			},
		],
		en: [
			{
				picture: "island", title: "Lighthouse West", summary: "An exploration game where the light of the lighthouse reveals the island.", topics: ["Q7889", "Q735"], pro: true,
				stars: [5, 4, 5, 5, 4, 5],
				reviews: [
					{ name: "Alma Viremont", drawing: 873, field: "Level design", stars: 5, text: "The beam guides the player without a single arrow on screen. Make it wider in the cave, where the path gets lost." },
					{ name: "Oscar Lindevall", drawing: 1108, field: "Accessibility", stars: 4, text: "The island stays readable in shades of grey. A setting to slow down the light is missing." },
					{ name: "Maïa Soubeyre", drawing: 39, field: "Art direction", stars: 5, text: "The contrast between night and day makes you want to move forward at once." },
				],
			},
			{
				picture: "fan", title: "Family Fan", summary: "Five generations of ancestors on a single page, with the branches still to fill in.", topics: ["Q47307", "Q451553"], pro: false,
				stars: [5, 5, 4, 3, 5, 4, 5, 5, 4],
				reviews: [
					{ name: "Jeanne Albarède", drawing: 704, stars: 5, text: "My aunt found two cousins just by looking at the empty boxes." },
					{ name: "Youri Pascaline", drawing: 211, stars: 3, text: "Lovely in print, but double-barrelled names are cut in the last generation." },
					{ name: "Camille Ostrand", drawing: 1187, stars: 5, text: "Importing my tree worked the first time." },
				],
			},
		],
	},
};
