import type { ReactNode } from "react";
import type { Outcome, Stage } from "~/lib/domain/stages";

/** Small marks in front of a discreet link. */
type Gesture = "add" | "use" | "talk" | "tasks" | "draw";

/** One drawing for each stage and for each ending. The word is always next to it. */
const DRAWINGS: Record<Stage | Outcome | Gesture, ReactNode> = {
	// A place left empty.
	request: <><circle cx="12" cy="12" r="9" strokeDasharray="3.2 2.46" /><path d="M12 8.5v7M8.5 12h7" /></>,
	// Bricks laid by several people.
	build: <><path d="M2.5 13.5h9v6h-9zM12.5 13.5h9v6h-9z" /><path d="M7.5 4.5h9v6h-9z" /></>,
	// Something whole that exists: a project.
	live: <><path d="m12 2.8 8 4.6v9.2l-8 4.6-8-4.6V7.4z" /><path d="m4.3 7.6 7.7 4.4 7.7-4.4M12 12v9" /></>,
	// Put away, still at hand.
	closed: <><path d="M3 4.5h18v4.5H3zM5 9v10.5h14V9" /><path d="M10 13h4" /></>,
	solved: <path d="m5 12.5 4.5 4.5L19 7.5" />,
	moved: <path d="M4 12h15M13 6l6 6-6 6" />,
	add: <path d="M12 5v14M5 12h14" />,
	use: <><circle cx="12" cy="12" r="9" /><path d="m8 12.3 2.8 2.8L16 9.5" /></>,
	talk: <path d="M4 5h16v11h-8l-4.5 4v-4H4z" />,
	draw: <path d="m4 20 1-4.5L16.5 4a2 2 0 0 1 3 0l.5.5a2 2 0 0 1 0 3L8.5 19zM14.5 6l3.5 3.5" />,
	tasks: <path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20M4 6.5h1.5M4 12h1.5M4 17.5h1.5" />,
	stopped: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
};

export function StageIcon({ name, size = 20 }: { name: Stage | Outcome | Gesture; size?: number }) {
	return (
		<svg className="stage-icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
			strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			{DRAWINGS[name]}
		</svg>
	);
}
