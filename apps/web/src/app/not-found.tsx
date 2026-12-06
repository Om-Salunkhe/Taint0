import { Button, Link } from "@taintzero/ui";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <h2 className="mb-2 text-3xl font-bold text-foreground">
        Page not found
      </h2>
      <p className="mb-6 text-muted">
        This link is broken or the page has moved.
      </p>
      <Link href="/" animated={false}>
        <Button variant="primary">Go to the home page</Button>
      </Link>
    </div>
  );
}
