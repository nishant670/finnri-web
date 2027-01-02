// A stand-in for finnri-api, just big enough for the browser tests.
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

// ── The friend's path (e2e/friend-path.spec.ts) ─────────────────────────────
//
// One made-up trip: Nishant made "Goa trip" with Aditi and Vikram and shared
// its link. The visitor joins as a guest, and from then on this server keeps
// what they add, the way the real API would: an expense saved from the group
// becomes a bill split with everyone, a settle-up is kept as "pending" until
// the other person says yes. `POST /test/reset` starts the trip over, and
// `GET /test/state` shows what the site actually sent.
const INVITE_TOKEN = "Fr1end_Path-T0kenAbCdE";
const GROUP_ID = 7;
const STAMP = "2026-12-12T09:00:00Z";
const PEOPLE = [{ id: 1, name: "Nishant", email: "nishant@example.com" }, { id: 2, name: "Aditi", email: "" }, { id: 3, name: "Vikram", email: "" }];
const PAYMENT_MODES = new Set(["", "cash", "upi", "bank_transfer", "card", "wallet", "other"]);

function freshWorld(options = {}) {
    return {
        // `has_account`: the visitor has signed in before. This server has one
        // door, the guest one, so it answers there as that person.
        user: options.has_account === true ? { ...guest, is_guest: false, username: "Rohan", email: "rohan@example.com" } : { ...guest },
        joined: false,
        // The visitor's own saved UPI ID for Nishant, which almost nobody has.
        friendUpiID: typeof options.friend_upi_id === "string" ? options.friend_upi_id : "",
        nextID: 100,
        // What the group already held: Nishant paid both, everyone shares equally.
        bills: [
            { id: 11, entry_id: null, title: "Dinner at Britto’s", date: "2026-12-14", total: 3600, payer: 1, shares: { viewer: 900, 1: 900, 2: 900, 3: 900 } },
            { id: 12, entry_id: null, title: "Cab from the airport", date: "2026-12-13", total: 600, payer: 1, shares: { viewer: 150, 1: 150, 2: 150, 3: 150 } },
        ],
        settlements: [],
        received: { accepts: [], entries: [], settlements: [] },
    };
}

let world = freshWorld();

const friendRows = () => PEOPLE.map((person) => ({
    id: person.id, user_id: world.user.id, name: person.name, email: person.email, phone: "", archived: false, created_at: STAMP, updated_at: STAMP,
    ...(person.id === 1 && world.friendUpiID ? { upi_id: world.friendUpiID } : {}),
}));

const groupRow = () => ({
    id: GROUP_ID, user_id: 9, name: "Goa trip", archived: false, members: [], owner_name: "Nishant", viewer_role: "member",
    viewer_members: [
        { slot: "owner", friend_id: 1, name: "Nishant", is_viewer: false },
        { slot: "2", friend_id: 2, name: "Aditi", is_viewer: false },
        { slot: "3", friend_id: 3, name: "Vikram", is_viewer: false },
        { slot: "viewer", friend_id: 0, name: world.user.username, is_viewer: true },
    ],
    created_at: STAMP, updated_at: STAMP,
});

const billRow = (bill) => ({
    id: bill.id, user_id: bill.payer === "viewer" ? world.user.id : 9, entry_id: bill.entry_id, group_id: GROUP_ID, group: groupRow(),
    title: bill.title, total_amount: bill.total, currency: "INR", date: bill.date, notes: "",
    // The visitor's own bill names their friends; somebody else's names that person's, which the page must not read.
    participants: bill.payer === "viewer" ? PEOPLE.map((person) => ({ id: bill.id * 10 + person.id, friend_id: person.id, friend: friendRows()[person.id - 1], share_amount: bill.shares[person.id], direction: "friend_owes_user" })) : [],
    viewer_shares: [
        { slot: "viewer", friend_id: 0, name: world.user.username, is_viewer: true, paid: bill.payer === "viewer" ? bill.total : 0, share: bill.shares.viewer },
        ...PEOPLE.map((person) => ({ slot: person.id === 1 ? "owner" : String(person.id), friend_id: person.id, name: person.name, is_viewer: false, paid: bill.payer === person.id ? bill.total : 0, share: bill.shares[person.id] })),
    ],
    created_at: STAMP, updated_at: STAMP,
});

/** Where the visitor stands with one person: positive when that person owes them. */
function standingWith(friendID) {
    let amount = 0;
    for (const bill of world.bills) {
        if (bill.payer === "viewer") amount += bill.shares[friendID];
        else if (bill.payer === friendID) amount -= bill.shares.viewer;
    }
    for (const settlement of world.settlements) {
        if (settlement.friend_id !== friendID || settlement.status === "denied") continue;
        amount += settlement.direction === "user_paid_friend" ? settlement.amount : -settlement.amount;
    }
    return Math.round(amount * 100) / 100;
}

const settlementItem = (settlement) => ({
    id: `settlement-${settlement.id}`, type: "settlement", record_id: settlement.id,
    title: settlement.direction === "user_paid_friend" ? `You paid ${PEOPLE[settlement.friend_id - 1].name}` : `${PEOPLE[settlement.friend_id - 1].name} paid you`,
    date: settlement.date, amount: settlement.amount, friend_id: settlement.friend_id, direction: settlement.direction, status: settlement.status,
    group_id: settlement.group_id, group_name: settlement.group_id ? "Goa trip" : undefined, payment_mode: settlement.payment_mode, notes: settlement.notes, created_at: STAMP,
});

/** Saving a transaction; with `split`, the bill it becomes in the group. */
function createEntry(body) {
    world.received.entries.push(body);
    const amount = Number(body?.amount);
    if (!body || !(amount > 0) || !body.account_id) return [400, { error: "amount and account_id are required" }];
    const id = world.nextID++;
    if (body.split) {
        const participants = Array.isArray(body.split.participants) ? body.split.participants : [];
        const known = participants.every((participant) => PEOPLE.some((person) => person.id === participant.friend_id) && participant.direction === "friend_owes_user" && participant.share_amount > 0);
        const shared = participants.reduce((sum, participant) => sum + Number(participant.share_amount || 0), 0);
        if (!world.joined || body.split.group_id !== GROUP_ID || !participants.length || !known || shared > amount + 0.01) return [422, { error: "split participants must belong to this group" }];
        const shares = { viewer: Math.round((amount - shared) * 100) / 100 };
        for (const participant of participants) shares[participant.friend_id] = Number(participant.share_amount);
        for (const person of PEOPLE) shares[person.id] ??= 0;
        world.bills.push({ id: world.nextID++, entry_id: id, title: body.title || body.merchant || "Expense", date: body.date, total: amount, payer: "viewer", shares });
    }
    return [201, { id, user_id: world.user.id, title: body.title || body.merchant || "Expense", amount, currency: "INR", source: "manual", type: body.type || "expense", category: body.category || "Misc", mode: "cash", date: body.date, tags: body.tags || [], notes: body.notes || "", account_id: body.account_id, created_at: STAMP }];
}

/** Recording a payment. The other person is on Finnri, so it waits for their yes. */
function createSettlement(body) {
    world.received.settlements.push(body);
    const amount = Number(body?.amount);
    const direction = body?.direction;
    if (!body || !PEOPLE.some((person) => person.id === body.friend_id) || !(amount > 0)) return [400, { error: "friend_id and a positive amount are required" }];
    if (direction !== "user_paid_friend" && direction !== "friend_paid_user") return [400, { error: "direction is invalid" }];
    if (!PAYMENT_MODES.has(body.payment_mode ?? "")) return [400, { error: "payment_mode is invalid" }];
    if (body.group_id !== undefined && body.group_id !== GROUP_ID) return [422, { error: "group not found" }];
    const settlement = { id: world.nextID++, user_id: world.user.id, friend_id: body.friend_id, amount, direction, date: body.date, notes: body.notes || "", status: "pending", group_id: body.group_id, payment_mode: body.payment_mode || "" };
    world.settlements.push(settlement);
    return [201, { ...settlement, created_at: STAMP, updated_at: STAMP }];
}

const invitePreview = () => ({ token: INVITE_TOKEN, group_id: GROUP_ID, group_name: "Goa trip", owner_name: "Nishant", member_count: PEOPLE.length, status: "active", expires_at: "2099-01-01T00:00:00Z" });

const signedInRoutes = {
    "GET /v1/dashboard": (url) => dashboard(url.searchParams.get("start_date") || "", url.searchParams.get("end_date") || ""),
    "GET /v1/subscriptions": () => [],
    "GET /v1/notifications": () => ({ notifications: [], unread_count: 0 }),
    "GET /v1/notifications/unread-count": () => ({ unread_count: 0 }),
    [`GET /v1/split/invites/${INVITE_TOKEN}`]: () => ({ token: INVITE_TOKEN, group: groupRow(), owner_name: "Nishant", member_count: PEOPLE.length, status: "active" }),
    "GET /v1/split/friends": () => (world.joined ? friendRows() : []),
    "GET /v1/split/groups": () => (world.joined ? [groupRow()] : []),
    "GET /v1/split/bills": () => (world.joined ? world.bills.map(billRow) : []),
    "GET /v1/split/balances": () => (world.joined ? friendRows().map((friend) => { const net = standingWith(friend.id); return { friend, total_owed_by_friend: Math.max(net, 0), total_owed_to_friend: Math.max(-net, 0), net_balance: net }; }) : []),
    "GET /v1/split/settlements/pending": () => ({ settlements: [] }),
    "GET /v1/split/activity": (url) => {
        const items = url.searchParams.get("type") === "settlement" || !url.searchParams.get("type") ? world.settlements.map(settlementItem) : [];
        return { items, page: 1, page_size: Number(url.searchParams.get("page_size") || 20), total: items.length };
    },
    "GET /v1/accounts": () => [{ id: 1, user_id: world.user.id, type: "cash", name: "Cash", color: "", provider: "", identifier: "", credit_limit: 0, due_day: 0, fee_month: "", balance: 0, is_default: true, created_at: STAMP, updated_at: STAMP }],
    "GET /v1/categories": () => ({ categories: ["Food & Drinks", "Transport", "Shopping", "Bills", "Entertainment", "Travel", "Family/Gifts", "Misc"], default: "Misc", income_categories: ["Salary", "Other income"], income_default: "Other income" }),
};

// Writes the friend's path makes; each answers [status, body].
const signedInWrites = {
    [`POST /v1/split/invites/${INVITE_TOKEN}/accept`]: (body) => {
        world.received.accepts.push(body ?? {});
        world.joined = true;
        const name = typeof body?.display_name === "string" ? body.display_name.trim() : "";
        if (name) world.user = { ...world.user, username: name };
        return [200, { group: groupRow(), ...(name ? { user: world.user } : {}) }];
    },
    "POST /v1/entries": createEntry,
    "POST /v1/split/settlements": createSettlement,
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

    // Test controls, on this fake server only.
    if (route === "POST /test/reset") { world = freshWorld((await readJSON(request)) ?? {}); return send(response, 200, { reset: true }); }
    if (route === "GET /test/state") return send(response, 200, { joined: world.joined, user: world.user, ...world.received });

    // An invite can be looked at before signing in, like the real one.
    if (request.method === "GET" && /^\/v1\/split\/invites\/[^/]+\/preview$/.test(url.pathname)) {
        return url.pathname === `/v1/split/invites/${INVITE_TOKEN}/preview` ? send(response, 200, invitePreview()) : send(response, 404, { error: "split_group_invite_not_found" });
    }

    if (route === "POST /v1/auth/guest") {
        const body = await readJSON(request);
        if (!body || !body.device_id || !body.guest_secret) return send(response, 400, { error: "device_id and guest_secret are required" });
        return send(response, 200, { token: TOKEN, expires_at: "2099-01-01T00:00:00Z", user: world.user });
    }

    if (request.headers.authorization !== `Bearer ${TOKEN}`) return send(response, 401, { error: "unauthorized" });

    if (route === "POST /v1/auth/logout") return send(response, 200, { message: "signed out" });

    const handler = signedInRoutes[route];
    if (handler) return send(response, 200, handler(url));

    const write = signedInWrites[route];
    if (write) {
        const [status, payload] = write(await readJSON(request));
        return send(response, status, payload);
    }

    // A page that starts calling something new should fail loudly here, not
    // render an empty state that happens to pass.
    console.error(`mock-api: no answer for ${route}`);
    return send(response, 404, { error: "not_found", route });
});

server.listen(port, "127.0.0.1", () => console.log(`mock-api listening on http://127.0.0.1:${port}`));
