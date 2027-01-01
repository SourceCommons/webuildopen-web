import type { ReactNode } from "react";
import type { Outcome, Stage } from "~/lib/domain/stages";

/** One drawing for each stage and for each ending. The word is always next to it. */
const DRAWINGS: Record<Stage | Outcome, ReactNode> = {
	// A place left empty.
	request: <><circle cx="12" cy="12" r="9" strokeDasharray="3.2 2.46" /><path d="M12 8.5v7M8.5 12h7" /></>,
	// Bricks laid by several people.
	build: <><path d="M2.5 13.5h9v6h-9zM12.5 13.5h9v6h-9z" /><path d="M7.5 4.5h9v6h-9z" /></>,
	// Up and running.
	live: <><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l5.5-3.5z" /></>,
	// Put away, still at hand.
	closed: <><path d="M3 4.5h18v4.5H3zM5 9v10.5h14V9" /><path d="M10 13h4" /></>,
	solved: <path d="m5 12.5 4.5 4.5L19 7.5" />,
	moved: <path d="M4 12h15M13 6l6 6-6 6" />,
	stopped: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
};

export function StageIcon({ name, size = 20 }: { name: Stage | Outcome; size?: number }) {
	return (
		<svg className="stage-icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
			strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			{DRAWINGS[name]}
		</svg>
	);
}
