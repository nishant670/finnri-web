/**
 * Who is in a split group, from the reader's side.
 *
 * `group.members` is the owner's address book. For the owner that is the whole
 * group bar themselves. For somebody who joined through an invite it is wrong
 * twice: it lists them as one of the "others" and leaves out the owner, and its
 * friend ids are the owner's rows, which the server refuses on the member's own
 * bills ("must belong to this group"). The API restates the roster per reader
 * as `viewer_members`; this reads that. `members` stands in only for the
 * owner. A member whose response carries no `viewer_members` (the API could
 * not place them in the group yet) gets a headcount and no names, never the
 * owner's list.
 */

export interface RosterGroup {
    viewer_role?: string;
    members?: { friend_id: number; friend?: { name?: string } | null }[] | null;
    viewer_members?: { friend_id: number; name: string; is_viewer: boolean }[] | null;
}

export interface RosterPerson {
    /** The reader's own friend row for this person; 0 when there is none yet. */
    friendID: number;
    name: string;
}

export interface GroupRoster {
    /** Everybody except the reader. Empty when `resolved` is false. */
    others: RosterPerson[];
    /** Everybody, the reader included. */
    size: number;
    /** False when the people could not be named from the reader's side. */
    resolved: boolean;
}

export function groupRoster(group: RosterGroup): GroupRoster {
    const viewerMembers = group.viewer_members;
    if (viewerMembers && viewerMembers.length > 0) {
        const others = viewerMembers
            .filter((member) => !member.is_viewer)
            .map((member) => ({ friendID: member.friend_id || 0, name: member.name?.trim() || "Group member" }));
        return { others, size: viewerMembers.length, resolved: true };
    }
    const members = group.members || [];
    // The owner's list includes the member and leaves out the owner, so the
    // count still works out (owner + list) but the names and ids do not.
    if (group.viewer_role === "member") return { others: [], size: members.length + 1, resolved: false };
    const others = members.map((member) => ({ friendID: member.friend_id, name: member.friend?.name?.trim() || "Group member" }));
    return { others, size: others.length + 1, resolved: true };
}

/** "Asha, Ravi and you", "Just you" for a group of one, or a headcount when the names are unknown. */
export function groupPeopleLabel(group: RosterGroup): string {
    const { others, size, resolved } = groupRoster(group);
    if (!resolved) return size > 1 ? `You and ${size - 1} ${size - 1 === 1 ? "other" : "others"}` : "Just you";
    if (others.length === 0) return "Just you";
    return `${others.map((person) => person.name).join(", ")} and you`;
}

export interface GroupSplit {
    /** The reader's own friend ids for everyone the expense is split with. */
    friendIDs: number[];
    /** Each person's equal share, the reader included. */
    share: number;
    /** Names of people in the group who cannot be put on a bill yet. */
    missing: string[];
    resolved: boolean;
}

/**
 * The people a new expense in this group is split with, and each equal share.
 * The share is divided among the people actually on the bill, so anybody who
 * cannot be named yet is left out openly rather than carried by the payer.
 */
export function groupSplitParticipants(group: RosterGroup, amount: number): GroupSplit {
    const { others, resolved } = groupRoster(group);
    const included = others.filter((person) => person.friendID > 0);
    const friendIDs = included.map((person) => person.friendID);
    const share = amount > 0 && friendIDs.length > 0 ? Number((amount / (friendIDs.length + 1)).toFixed(2)) : 0;
    return { friendIDs, share, missing: others.filter((person) => person.friendID <= 0).map((person) => person.name), resolved };
}
