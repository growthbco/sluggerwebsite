import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { AdminDiscordSummary } from "../../src/components/admin-discord-summary";

const scenarios = ["success", "loading", "failure", "missing-bot", "missing-migration", "reconciliation", "stale-source"];
const scenario = new URLSearchParams(window.location.search).get("scenario") ?? "success";

function Fixture() {
  const [metrics, setMetrics] = useState({ gets: 0, posts: 0 });
  useEffect(() => {
    const poll = () => fetch(`/fixture/metrics?scenario=${scenario}`).then((response) => response.json()).then(setMetrics);
    void poll();
    const timer = setInterval(poll, 500);
    return () => clearInterval(timer);
  }, []);
  return <main>
    <h1>Discord summary UI fixture</h1>
    <p>Local simulated API · no database or Discord access</p>
    <nav aria-label="Fixture scenarios">{scenarios.map((value) => <a key={value} href={`/?scenario=${value}`}>{value}</a>)}</nav>
    <p role="status">API requests: GET {metrics.gets} · POST {metrics.posts}</p>
    {scenario === "loading" ? <button onClick={() => fetch(`/fixture/release?scenario=${scenario}`, { method: "POST" })}>Release loading response</button> : null}
    <AdminDiscordSummary teamOrderId="12345678-1234-4234-8234-123456789abc" />
  </main>;
}

createRoot(document.getElementById("root")!).render(<Fixture />);
