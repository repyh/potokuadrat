import "server-only";

import { and, asc, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { UserRole } from "@/contracts/team";
import * as schema from "@/server/db/schema";
import { accounts, invitations, sessions, users } from "@/server/db/schema";

export interface TeamMemberRecord {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  disabledAt: Date | null;
  /** Raw aggregate value; Postgres returns timestamptz as text for `max()`. */
  lastActiveAt: Date | string | null;
  createdAt: Date;
}

export interface TeamInvitationRecord {
  id: string;
  email: string;
  role: UserRole;
  invitedByEmail: string | null;
  expiresAt: Date;
  acceptedAt: Date | null;
  createdAt: Date;
}

export interface UserLookupRecord {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  disabledAt: Date | null;
}

export interface CreateInvitationRecordInput {
  email: string;
  role: UserRole;
  tokenHash: string;
  invitedByUserId: string | null;
  expiresAt: Date;
  now: Date;
}

export interface AcceptInvitationRecordInput {
  tokenHash: string;
  name: string;
  passwordHash: string;
  now: Date;
  generateId: () => string;
}

export type AcceptInvitationRecordResult =
  | {
      status: "accepted";
      user: { id: string; name: string; email: string; role: UserRole };
    }
  | { status: "invalid" }
  | { status: "expired" }
  | { status: "used" }
  | { status: "email_exists" };

export type UpdateRoleRecordResult =
  | { status: "updated"; member: TeamMemberRecord; previousRole?: UserRole }
  | { status: "not_found" }
  | { status: "disabled" }
  | { status: "last_admin" };

export type ResetPasswordRecordResult =
  | { status: "updated"; email?: string; name?: string }
  | { status: "not_found" }
  | { status: "disabled" };

export type DisableUserRecordResult =
  | { status: "disabled"; member: TeamMemberRecord; wasAlreadyDisabled?: boolean }
  | { status: "not_found" }
  | { status: "last_admin" };

export interface TeamRepository {
  listMembers(): Promise<TeamMemberRecord[]>;
  listPendingInvitations(now: Date): Promise<TeamInvitationRecord[]>;
  findUserByEmail(email: string): Promise<UserLookupRecord | null>;
  findInvitationById(invitationId: string): Promise<TeamInvitationRecord | null>;
  findInvitationByTokenHash(tokenHash: string): Promise<TeamInvitationRecord | null>;
  createOrReplacePendingInvitation(
    input: CreateInvitationRecordInput,
  ): Promise<TeamInvitationRecord>;
  rotateInvitationToken(
    invitationId: string,
    tokenHash: string,
    expiresAt: Date,
    now: Date,
  ): Promise<TeamInvitationRecord | null>;
  deletePendingInvitation(invitationId: string): Promise<boolean>;
  acceptInvitation(input: AcceptInvitationRecordInput): Promise<AcceptInvitationRecordResult>;
  updateUserRole(userId: string, role: UserRole, now: Date): Promise<UpdateRoleRecordResult>;
  resetUserPassword(
    userId: string,
    passwordHash: string,
    now: Date,
    generateId: () => string,
  ): Promise<ResetPasswordRecordResult>;
  disableUser(userId: string, now: Date): Promise<DisableUserRecordResult>;
}

type Database = NodePgDatabase<typeof schema>;

const memberColumns = {
  id: users.id,
  name: users.name,
  email: users.email,
  role: users.role,
  disabledAt: users.disabledAt,
  lastActiveAt:
    sql<string | null>`(select max(greatest(s.updated_at, s.created_at)) from sessions s where s.user_id = ${users.id})`,
  createdAt: users.createdAt,
};

const invitationColumns = {
  id: invitations.id,
  email: invitations.email,
  role: invitations.role,
  invitedByEmail: users.email,
  expiresAt: invitations.expiresAt,
  acceptedAt: invitations.acceptedAt,
  createdAt: invitations.createdAt,
};

export function createDrizzleTeamRepository(db: Database): TeamRepository {
  async function findMemberRow(
    executor: Pick<Database, "select">,
    userId: string,
  ): Promise<TeamMemberRecord | null> {
    const [row] = await executor
      .select(memberColumns)
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return row ?? null;
  }

  async function findInvitationRow(
    executor: Pick<Database, "select">,
    invitationId: string,
  ): Promise<TeamInvitationRecord | null> {
    const [row] = await executor
      .select(invitationColumns)
      .from(invitations)
      .leftJoin(users, eq(invitations.invitedByUserId, users.id))
      .where(eq(invitations.id, invitationId))
      .limit(1);
    return row ?? null;
  }

  return {
    async listMembers() {
      return db
        .select(memberColumns)
        .from(users)
        .orderBy(asc(users.createdAt), asc(users.email));
    },

    async listPendingInvitations(now) {
      return db
        .select(invitationColumns)
        .from(invitations)
        .leftJoin(users, eq(invitations.invitedByUserId, users.id))
        .where(and(isNull(invitations.acceptedAt), gt(invitations.expiresAt, now)))
        .orderBy(desc(invitations.createdAt), desc(invitations.id));
    },

    async findUserByEmail(email) {
      const normalized = email.trim().toLowerCase();
      const [row] = await db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          disabledAt: users.disabledAt,
        })
        .from(users)
        .where(sql`lower(${users.email}) = ${normalized}`)
        .limit(1);

      return row ?? null;
    },

    async findInvitationById(invitationId) {
      return findInvitationRow(db, invitationId);
    },

    async findInvitationByTokenHash(tokenHash) {
      const [row] = await db
        .select(invitationColumns)
        .from(invitations)
        .leftJoin(users, eq(invitations.invitedByUserId, users.id))
        .where(eq(invitations.tokenHash, tokenHash))
        .limit(1);

      return row ?? null;
    },

    async createOrReplacePendingInvitation(input) {
      const normalizedEmail = input.email.trim().toLowerCase();

      return db.transaction(async (tx) => {
        await tx
          .delete(invitations)
          .where(
            and(
              sql`lower(${invitations.email}) = ${normalizedEmail}`,
              isNull(invitations.acceptedAt),
            ),
          );

        const [inserted] = await tx
          .insert(invitations)
          .values({
            email: normalizedEmail,
            role: input.role,
            tokenHash: input.tokenHash,
            invitedByUserId: input.invitedByUserId,
            expiresAt: input.expiresAt,
            createdAt: input.now,
            updatedAt: input.now,
          })
          .returning({ id: invitations.id });

        const record = await findInvitationRow(tx, inserted.id);
        if (!record) {
          throw new Error("Created invitation could not be loaded.");
        }
        return record;
      });
    },

    async rotateInvitationToken(invitationId, tokenHash, expiresAt, now) {
      return db.transaction(async (tx) => {
        const [updated] = await tx
          .update(invitations)
          .set({ tokenHash, expiresAt, updatedAt: now })
          .where(and(eq(invitations.id, invitationId), isNull(invitations.acceptedAt)))
          .returning({ id: invitations.id });

        if (!updated) {
          return null;
        }

        return findInvitationRow(tx, updated.id);
      });
    },

    async deletePendingInvitation(invitationId) {
      const deleted = await db
        .delete(invitations)
        .where(and(eq(invitations.id, invitationId), isNull(invitations.acceptedAt)))
        .returning({ id: invitations.id });

      return deleted.length > 0;
    },

    async acceptInvitation(input) {
      return db.transaction(async (tx) => {
        const [invitation] = await tx
          .select({
            id: invitations.id,
            email: invitations.email,
            role: invitations.role,
            expiresAt: invitations.expiresAt,
            acceptedAt: invitations.acceptedAt,
          })
          .from(invitations)
          .where(eq(invitations.tokenHash, input.tokenHash))
          .for("update")
          .limit(1);

        if (!invitation) {
          return { status: "invalid" };
        }

        if (invitation.acceptedAt !== null) {
          return { status: "used" };
        }

        if (invitation.expiresAt.getTime() <= input.now.getTime()) {
          return { status: "expired" };
        }

        const normalizedEmail = invitation.email.trim().toLowerCase();
        const [existingUser] = await tx
          .select({ id: users.id })
          .from(users)
          .where(sql`lower(${users.email}) = ${normalizedEmail}`)
          .limit(1);

        if (existingUser) {
          return { status: "email_exists" };
        }

        const userId = input.generateId();
        const accountRowId = input.generateId();
        const trimmedName = input.name.trim();

        await tx.insert(users).values({
          id: userId,
          name: trimmedName,
          email: normalizedEmail,
          emailVerified: true,
          role: invitation.role,
          disabledAt: null,
          createdAt: input.now,
          updatedAt: input.now,
        });

        await tx.insert(accounts).values({
          id: accountRowId,
          accountId: userId,
          providerId: "credential",
          userId,
          password: input.passwordHash,
          createdAt: input.now,
          updatedAt: input.now,
        });

        await tx
          .update(invitations)
          .set({ acceptedAt: input.now, updatedAt: input.now })
          .where(eq(invitations.id, invitation.id));

        return {
          status: "accepted",
          user: {
            id: userId,
            name: trimmedName,
            email: normalizedEmail,
            role: invitation.role,
          },
        };
      });
    },

    async updateUserRole(userId, role, now) {
      return db.transaction(async (tx) => {
        const locked = await tx
          .select({
            id: users.id,
            role: users.role,
            disabledAt: users.disabledAt,
          })
          .from(users)
          .where(or(eq(users.id, userId), and(eq(users.role, "admin"), isNull(users.disabledAt))))
          .orderBy(asc(users.id))
          .for("update");

        const target = locked.find((row) => row.id === userId);
        if (!target) {
          return { status: "not_found" };
        }

        if (target.disabledAt !== null) {
          return { status: "disabled" };
        }

        if (target.role === "admin" && role !== "admin") {
          const activeAdmins = locked.filter(
            (row) => row.role === "admin" && row.disabledAt === null,
          );
          if (activeAdmins.length <= 1) {
            return { status: "last_admin" };
          }
        }

        await tx
          .update(users)
          .set({ role, updatedAt: now })
          .where(eq(users.id, userId));

        const member = await findMemberRow(tx, userId);
        if (!member) {
          return { status: "not_found" };
        }
        return { status: "updated", member, previousRole: target.role };
      });
    },

    async resetUserPassword(userId, passwordHash, now, generateId) {
      return db.transaction(async (tx) => {
        const [target] = await tx
          .select({
            id: users.id,
            email: users.email,
            name: users.name,
            disabledAt: users.disabledAt,
          })
          .from(users)
          .where(eq(users.id, userId))
          .for("update")
          .limit(1);

        if (!target) {
          return { status: "not_found" };
        }

        if (target.disabledAt !== null) {
          return { status: "disabled" };
        }

        const updatedAccounts = await tx
          .update(accounts)
          .set({ password: passwordHash, updatedAt: now })
          .where(and(eq(accounts.userId, userId), eq(accounts.providerId, "credential")))
          .returning({ id: accounts.id });

        if (updatedAccounts.length === 0) {
          await tx.insert(accounts).values({
            id: generateId(),
            accountId: userId,
            providerId: "credential",
            userId,
            password: passwordHash,
            createdAt: now,
            updatedAt: now,
          });
        }

        await tx.delete(sessions).where(eq(sessions.userId, userId));
        await tx.update(users).set({ updatedAt: now }).where(eq(users.id, userId));

        return { status: "updated", email: target.email, name: target.name };
      });
    },

    async disableUser(userId, now) {
      return db.transaction(async (tx) => {
        const locked = await tx
          .select({
            id: users.id,
            role: users.role,
            disabledAt: users.disabledAt,
          })
          .from(users)
          .where(or(eq(users.id, userId), and(eq(users.role, "admin"), isNull(users.disabledAt))))
          .orderBy(asc(users.id))
          .for("update");

        const target = locked.find((row) => row.id === userId);
        if (!target) {
          return { status: "not_found" };
        }

        if (target.disabledAt === null && target.role === "admin") {
          const activeAdmins = locked.filter(
            (row) => row.role === "admin" && row.disabledAt === null,
          );
          if (activeAdmins.length <= 1) {
            return { status: "last_admin" };
          }
        }

        const wasAlreadyDisabled = target.disabledAt !== null;
        if (!wasAlreadyDisabled) {
          await tx
            .update(users)
            .set({ disabledAt: now, updatedAt: now })
            .where(eq(users.id, userId));
        }

        await tx.delete(sessions).where(eq(sessions.userId, userId));

        const member = await findMemberRow(tx, userId);
        if (!member) {
          return { status: "not_found" };
        }
        return { status: "disabled", member, wasAlreadyDisabled };
      });
    },
  };
}
