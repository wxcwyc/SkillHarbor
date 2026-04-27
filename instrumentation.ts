export const runtime = "nodejs";

export async function register() {
  // Keep instrumentation side-effect free to avoid pulling MongoDB into
  // non-Node compilation targets during development.
  void process.env.NEXT_RUNTIME;
}
