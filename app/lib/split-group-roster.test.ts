import assert from "node:assert/strict";
import test from "node:test";
import { listsReader, groupPeople, groupRoster, groupSplitParticipants } from "./split-group-roster";

// Nishant owns the group; Rohan (owner's row 11) and Kabir (owner's row 12) are in it.
const ownerView = {
    members: [{ friend_id: 11, friend: { name: "Rohan" } }, { friend_id: 12, friend: { name: "Kabir" } }],
    viewer_members: [
        { slot: "owner", friend_id: 0, name: "", is_viewer: true },
        { slot: "11", friend_id: 11, name: "Rohan", is_viewer: false },
        { slot: "12", friend_id: 12, name: "Kabir", is_viewer: false },
    ],
};

// The same group read by Rohan, who joined from an invite: his own rows are 40 (Nishant) and 41 (Kabir).
const memberView = {
    members: ownerView.members,
    viewer_members: [
        { slot: "owner", friend_id: 40, name: "Nishant", is_viewer: false },
        { slot: "11", friend_id: 0, name: "", is_viewer: true },
        { slot: "12", friend_id: 41, name: "Kabir", is_viewer: false },
    ],
};

test("a member who joined sees the owner and not themselves", () => {
    assert.equal(groupRoster(memberView).size, 3);
});

test("the owner's view is unchanged", () => {
    assert.equal(groupRoster(ownerView).size, 3);
});

test("a member's group expense is split with their own friend rows", () => {
    const split = groupSplitParticipants(memberView, 3000);
    assert.deepEqual(split.friendIDs, [40, 41]);
    assert.equal(split.share, 1000);
    assert.deepEqual(split.missing, []);
});

test("without viewer_members the owner's members are the roster", () => {
    const legacy = { members: ownerView.members };
    assert.deepEqual(groupSplitParticipants(legacy, 900), { friendIDs: [11, 12], share: 300, missing: [], resolved: true });
});

test("someone not linked yet is named, left off the split, and not charged to the payer", () => {
    const unlinked = { viewer_members: [memberView.viewer_members[0], memberView.viewer_members[1], { ...memberView.viewer_members[2], friend_id: 0 }] };
    // Split between the two people actually on the bill, not by the group of three.
    assert.deepEqual(groupSplitParticipants(unlinked, 300), { friendIDs: [40], share: 150, missing: ["Kabir"], resolved: true });
});

test("a member without viewer_members never gets the owner's list", () => {
    const placeless = { viewer_role: "member", members: ownerView.members };
    assert.equal(groupRoster(placeless).size, 3);
    assert.deepEqual(groupSplitParticipants(placeless, 300), { friendIDs: [], share: 0, missing: [], resolved: false });
});

test("a group of one is just you", () => {
    assert.equal(groupSplitParticipants({ members: [] }, 500).share, 0);
});

test("the people list shows the owner first and the reader as You", () => {
    const people = groupPeople({
        viewer_role: "member",
        viewer_members: [
            { slot: "owner", friend_id: 4, name: "Asha", is_viewer: false },
            { slot: "7", friend_id: 0, name: "", is_viewer: true },
            { slot: "8", friend_id: 5, name: " ", is_viewer: false },
        ],
    });
    assert.deepEqual(people?.map((person) => [person.name, person.isOwner, person.isViewer]), [["Asha", true, false], ["You", false, true], ["Group member", false, false]]);
});

test("the owner's own list gains them, and an unplaced member gets no names", () => {
    const members = [{ friend_id: 3, friend: { name: "Rohan" } }];
    assert.deepEqual(groupPeople({ members })?.map((person) => person.name), ["You", "Rohan"]);
    assert.equal(groupPeople({ viewer_role: "member", members }), null);
});

test("a member the group no longer lists is not one of its people", () => {
    assert.equal(listsReader({ viewer_role: "owner", members: [] }), true);
    assert.equal(listsReader({ viewer_role: "member", viewer_members: [{ friend_id: 0, name: "", is_viewer: true }] }), true);
    assert.equal(listsReader({ viewer_role: "member", viewer_members: null }), false);
});
