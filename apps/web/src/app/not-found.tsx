import { Button, Link } from "@taintzero/ui";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <h2 className="mb-2 text-3xl font-bold text-foreground">
        404 - Page Not Found
      </h2>
      <p className="mb-6 text-muted">
        The page you are looking for does not exist.
      </p>
      <Link href="/" animated={false}>
        <Button variant="primary">Return Home</Button>
      </Link>
    </div>
  );
}
