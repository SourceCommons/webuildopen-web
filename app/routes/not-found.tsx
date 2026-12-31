import { data } from "react-router";

/** Every address nobody answers to. The root error page does the rest. */
export function loader() {
	throw data(null, { status: 404 });
}

export function action() {
	throw data(null, { status: 404 });
}

export default function NotFound() {
	return null;
}
