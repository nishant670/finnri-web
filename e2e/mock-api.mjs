// A stand-in for finnri-api, just big enough for the browser smoke test.
//
// The test drives the real production build of this site; only the API behind
// its server proxy is fake. Like the real API, this one hands out a session
// token at sign-in and answers 401 to any signed-in route that does not carry
// it — so a dashboard that loads proves the cookie reached the proxy and the
// proxy turned it into a bearer.
import { createServer } from "node:http";

const port = Number(process.env.MOCK_API_PORT || 8161);
const TOKEN = "smoke-session-token";

const guest = {
    id: 1,
    uuid: "00000000-0000-4000-8000-000000000001",
    username: "Guest_59d8f84f",
    is_guest: true,
    has_pin: false,
    biometrics_enabled: false,
    created_at: "2026-11-01T00:00:00Z",
};

// One round, unmistakable figure the test looks for on the page.
const dashboard = (start, end) => ({
    period: { start, end },
    summary: {
        total_spent: 12345,
        total_income: 50000,
        daily_average: 411.5,
        transaction_count: 3,
        expense_count: 2,
        previous_total_spent: 0,
        spend_change: 0,
        spend_change_comparable: false,
    },
    top_categories: [{ category: "Food & Drinks", amount: 12345, percentage: 100, change: 0, change_comparable: false }],
    top_merchants: [{ merchant: "Smoke Test Cafe", amount: 12345, transaction_count: 2 }],
    account_spending: [],
    budget_statuses: [],
    daily_spending: [],
    recent_transactions: [],
    review_items: [],
    insights: [],
    recurring_candidates: [],
});

const signedInRoutes = {
    "GET /v1/dashboard": (url) => dashboard(url.searchParams.get("start_date") || "", url.searchParams.get("end_date") || ""),
    "GET /v1/subscriptions": () => [],
    "GET /v1/notifications": () => ({ notifications: [], unread_count: 0 }),
    "GET /v1/notifications/unread-count": () => ({ unread_count: 0 }),
};

function send(response, status, payload) {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(payload));
}

async function readJSON(request) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    try {
        return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    } catch {
        return null;
    }
}

const server = createServer(async (request, response) => {
    const url = new URL(request.url || "/", `http://${request.headers.host}`);
    const route = `${request.method} ${url.pathname}`;

    if (route === "GET /health") return send(response, 200, { status: "ok" });

    if (route === "POST /v1/auth/guest") {
        const body = await readJSON(request);
        if (!body || !body.device_id || !body.guest_secret) return send(response, 400, { error: "device_id and guest_secret are required" });
        return send(response, 200, { token: TOKEN, expires_at: "2099-01-01T00:00:00Z", user: guest });
    }

    if (request.headers.authorization !== `Bearer ${TOKEN}`) return send(response, 401, { error: "unauthorized" });

    if (route === "POST /v1/auth/logout") return send(response, 200, { message: "signed out" });

    const handler = signedInRoutes[route];
    if (handler) return send(response, 200, handler(url));

    // A page that starts calling something new should fail loudly here, not
    // render an empty state that happens to pass.
    console.error(`mock-api: no answer for ${route}`);
    return send(response, 404, { error: "not_found", route });
});

server.listen(port, "127.0.0.1", () => console.log(`mock-api listening on http://127.0.0.1:${port}`));
