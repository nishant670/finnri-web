/**
 * Who is in a split group, from the reader's side.
 *
 * `group.members` is the owner's address book. For the owner that is the whole
 * group bar themselves. For somebody who joined through an invite it is wrong
 * twice: it lists them as one of the "others" and leaves out the owner, and its
 * friend ids are the owner's rows, which the server refuses on the member's own
 * bills ("must belong to this group"). The API restates the roster per reader
 * as `viewer_members`; this reads that, and falls back to `members` only for
 * responses that do not carry it (the owner's own groups on an older API).
 */

export interface RosterGroup {
    members?: { friend_id: number; friend?: { name?: string } | null }[] | null;
    viewer_members?: { friend_id: number; name: string; is_viewer: boolean }[] | null;
}

export interface RosterPerson {
    /** The reader's own friend row for this person; 0 when there is none yet. */
    friendID: number;
    name: string;
}

export interface GroupRoster {
    /** Everybody except the reader. */
    others: RosterPerson[];
    /** Everybody, the reader included. */
    size: number;
}

export function groupRoster(group: RosterGroup): GroupRoster {
    const viewerMembers = group.viewer_members;
    if (viewerMembers && viewerMembers.length > 0) {
        const others = viewerMembers
            .filter((member) => !member.is_viewer)
            .map((member) => ({ friendID: member.friend_id || 0, name: member.name?.trim() || "Group member" }));
        return { others, size: viewerMembers.length };
    }
    const others = (group.members || []).map((member) => ({ friendID: member.friend_id, name: member.friend?.name?.trim() || "Group member" }));
    return { others, size: others.length + 1 };
}

/** "Asha, Ravi and you", or "Just you" for a group of one. */
export function groupPeopleLabel(group: RosterGroup): string {
    const { others } = groupRoster(group);
    if (others.length === 0) return "Just you";
    return `${others.map((person) => person.name).join(", ")} and you`;
}

/** The people a new expense in this group is split with, in the reader's own friend ids, plus each equal share. */
export function groupSplitParticipants(group: RosterGroup, amount: number): { friendIDs: number[]; share: number; missing: number } {
    const { others, size } = groupRoster(group);
    const friendIDs = others.map((person) => person.friendID).filter((id) => id > 0);
    const share = amount > 0 && size > 1 ? Number((amount / size).toFixed(2)) : 0;
    return { friendIDs, share, missing: others.length - friendIDs.length };
}
