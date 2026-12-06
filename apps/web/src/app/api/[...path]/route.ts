import { Problem, route } from "@/server/api";

// Any /api URL no route claims answers a Problem Details 404, like every other API error, not the HTML 404 page.
const notFound = route(async () => {
  throw new Problem(404, "NOT_FOUND", "Not found", "This address doesn't exist in the app's API.");
});

export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
