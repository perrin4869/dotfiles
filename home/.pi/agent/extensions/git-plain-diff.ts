import { env } from 'node:process';

// the shells set this to difft, whose side-by-side output neither the model nor rtk can read as a diff
export default function () {
	delete env.GIT_EXTERNAL_DIFF;
}
