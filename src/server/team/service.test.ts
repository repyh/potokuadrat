import { describe, expect, it, vi } from "vitest";

import { createRateLimiter } from "@/server/shares/rate-limit";

import type { TeamInvitationRecord, TeamMemberRecord, TeamRepository } from "./repository";
import {
  createTeamService,
  TeamConflictError,
  TeamInvitationError,
  TeamNotFoundError,
  TeamRateLimitError,
  TeamValidationError,
  type TeamServiceDeps,
} from "./service";
import { hashInviteToken } from "./token";

const NOW = new Date("2026-11-20T10:00:00.000Z");
const INVITE_ID = "11111111-1111-4111-8111-111111111111";

const inviter = {
  userId: "admin-1",
  name: "Studio Admin",
  email: "admin@example.com",
};

const sampleMember: TeamMemberRecord = {
  id: "user-1",
  name: "Ada",
  email: "ada@example.com",
  role: "member",
  disabledAt: null,
  lastActiveAt: "2026-11-19T12:00:00.000Z",
  createdAt: new Date("2026-11-01T00:00:00.000Z"),
};

const sampleInvitation: TeamInvitationRecord = {
  id: INVITE_ID,
  email: "newuser@example.com",
  role: "member",
  invitedByEmail: "admin@example.com",
  expiresAt: new Date("2026-11-27T10:00:00.000Z"),
  acceptedAt: null,
  createdAt: NOW,
};

function makeRepository(overrides: Partial<TeamRepository> = {}): TeamRepository {
  return {
    listMembers: vi.fn(async () => [sampleMember]),
    listPendingInvitations: vi.fn(async () => [sampleInvitation]),
    findUserByEmail: vi.fn(async () => null),
    findInvitationById: vi.fn(async () => sampleInvitation),
    findInvitationByTokenHash: vi.fn(async () => sampleInvitation),
    createOrReplacePendingInvitation: vi.fn(async (input) => ({
      ...sampleInvitation,
      email: input.email,
      role: input.role,
      expiresAt: input.expiresAt,
      createdAt: input.now,
    })),
    rotateInvitationToken: vi.fn(async (_id, _hash, expiresAt) => ({
      ...sampleInvitation,
      expiresAt,
    })),
    deletePendingInvitation: vi.fn(async () => true),
    acceptInvitation: vi.fn(async () => ({
      status: "accepted" as const,
      user: {
        id: "created-user",
        name: "New User",
        email: "newuser@example.com",
        role: "member" as const,
      },
    })),
    updateUserRole: vi.fn(async (_id, role) => ({
      status: "updated" as const,
      member: { ...sampleMember, role },
    })),
    resetUserPassword: vi.fn(async () => ({ status: "updated" as const })),
    disableUser: vi.fn(async () => ({
      status: "disabled" as const,
      member: { ...sampleMember, disabledAt: NOW },
    })),
    ...overrides,
  };
}

function build(
  repoOverrides: Partial<TeamRepository> = {},
  depOverrides: Partial<TeamServiceDeps> = {},
) {
  const repository = makeRepository(repoOverrides);
  const hashPassword = vi.fn(async (password: string) => `hash:${password}`);
  const deliverInvite = depOverrides.deliverInvite ?? vi.fn(async () => false);
  const service = createTeamService({
    repository,
    hashPassword,
    baseUrl: () => "https://gallery.test/",
    rateLimiter: createRateLimiter({ windowMs: 60_000, max: 3 }),
    now: () => NOW,
    generateId: () => "generated-id",
    ...depOverrides,
    deliverInvite,
  });
  return { repository, hashPassword, deliverInvite, service };
}

describe("createTeamService", () => {
  it("maps overview members and pending invitations without exposing tokens", async () => {
    const disabledMember: TeamMemberRecord = {
      ...sampleMember,
      id: "user-2",
      email: "disabled@example.com",
      disabledAt: new Date("2026-11-18T00:00:00.000Z"),
      lastActiveAt: null,
    };
    const { service } = build({
      listMembers: vi.fn(async () => [sampleMember, disabledMember]),
    });

    const overview = await service.overview();

    expect(overview.members).toEqual([
      {
        id: "user-1",
        name: "Ada",
        email: "ada@example.com",
        role: "member",
        status: "active",
        lastActiveAt: "2026-11-19T12:00:00.000Z",
        createdAt: "2026-11-01T00:00:00.000Z",
      },
      {
        id: "user-2",
        name: "Ada",
        email: "disabled@example.com",
        role: "member",
        status: "disabled",
        lastActiveAt: null,
        createdAt: "2026-11-01T00:00:00.000Z",
      },
    ]);
    expect(overview.invitations).toEqual([
      {
        id: INVITE_ID,
        email: "newuser@example.com",
        role: "member",
        invitedByEmail: "admin@example.com",
        expiresAt: "2026-11-27T10:00:00.000Z",
        createdAt: "2026-11-20T10:00:00.000Z",
      },
    ]);
    expect(JSON.stringify(overview)).not.toContain("token");
  });

  it("creates an invitation with 7-day expiry, hashed token, and copyable inviteUrl", async () => {
    const { service, repository, deliverInvite } = build(
      {},
      { deliverInvite: vi.fn(async () => true) },
    );

    const issued = await service.inviteUser(inviter, {
      email: "  NewUser@Example.COM ",
      role: "member",
    });

    expect(issued.emailed).toBe(true);
    expect(issued.inviteUrl).toMatch(/^https:\/\/gallery\.test\/invite\?token=[A-Za-z0-9_-]+$/);
    expect(issued.invitation.email).toBe("newuser@example.com");
    expect(issued.invitation.expiresAt).toBe("2026-11-27T10:00:00.000Z");

    const token = new URL(issued.inviteUrl).searchParams.get("token")!;
    expect(repository.createOrReplacePendingInvitation).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "newuser@example.com",
        role: "member",
        tokenHash: hashInviteToken(token),
        invitedByUserId: "admin-1",
      }),
    );
    expect(deliverInvite).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "newuser@example.com",
        inviteUrl: issued.inviteUrl,
      }),
    );
  });

  it("still returns inviteUrl with emailed: false if mail delivery throws and redacts token in logs", async () => {
    const { service } = build(
      {},
      {
        deliverInvite: vi.fn(async (event) => {
          throw new Error(`SMTP failed for ${event.inviteUrl} password=topsecret`);
        }),
      },
    );

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const issued = await service.inviteUser(inviter, {
        email: "guest@example.com",
        role: "admin",
      });

      expect(issued.emailed).toBe(false);
      expect(issued.inviteUrl).toContain("/invite?token=");
      const token = new URL(issued.inviteUrl).searchParams.get("token")!;
      const logged = errorSpy.mock.calls.map((args) => args.join(" ")).join("\n");
      expect(logged).not.toContain(token);
      expect(logged).not.toContain("topsecret");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("rejects inviting an email that already belongs to an existing user", async () => {
    const { service } = build({
      findUserByEmail: vi.fn(async () => ({
        id: "user-1",
        name: "Ada",
        email: "ada@example.com",
        role: "member" as const,
        disabledAt: null,
      })),
    });

    await expect(
      service.inviteUser(inviter, { email: "ada@example.com", role: "member" }),
    ).rejects.toBeInstanceOf(TeamConflictError);
  });

  it("rate-limits repeated invitations and resends per email", async () => {
    const { service } = build(
      {},
      { rateLimiter: createRateLimiter({ windowMs: 60_000, max: 2 }) },
    );

    await service.inviteUser(inviter, { email: "limit@example.com", role: "member" });
    await service.inviteUser(inviter, { email: "LIMIT@example.com", role: "member" });

    await expect(
      service.inviteUser(inviter, { email: "limit@example.com", role: "member" }),
    ).rejects.toBeInstanceOf(TeamRateLimitError);
  });

  it("rotates token on resend and rejects missing or accepted invitations", async () => {
    const { service, repository } = build();
    const resent = await service.resendInvitation(inviter, INVITE_ID);
    const token = new URL(resent.inviteUrl).searchParams.get("token")!;

    expect(repository.rotateInvitationToken).toHaveBeenCalledWith(
      INVITE_ID,
      hashInviteToken(token),
      new Date("2026-11-27T10:00:00.000Z"),
      NOW,
    );

    const { service: acceptedService } = build({
      findInvitationById: vi.fn(async () => ({ ...sampleInvitation, acceptedAt: NOW })),
    });
    await expect(acceptedService.resendInvitation(inviter, INVITE_ID)).rejects.toBeInstanceOf(
      TeamNotFoundError,
    );
  });

  it("validates invitation previews and rejections for invalid, expired, and used tokens", async () => {
    const { service } = build();
    const preview = await service.previewInvitation("raw-token-value-123456");
    expect(preview).toEqual({
      email: "newuser@example.com",
      role: "member",
      expiresAt: "2026-11-27T10:00:00.000Z",
    });

    const missing = build({ findInvitationByTokenHash: vi.fn(async () => null) }).service;
    await expect(missing.previewInvitation("bad-token-123456")).rejects.toMatchObject({
      name: "TeamInvitationError",
      reason: "invalid",
    });

    const used = build({
      findInvitationByTokenHash: vi.fn(async () => ({ ...sampleInvitation, acceptedAt: NOW })),
    }).service;
    await expect(used.previewInvitation("used-token-123456")).rejects.toMatchObject({
      name: "TeamInvitationError",
      reason: "used",
    });

    const expired = build({
      findInvitationByTokenHash: vi.fn(async () => ({
        ...sampleInvitation,
        expiresAt: new Date("2026-11-19T00:00:00.000Z"),
      })),
    }).service;
    await expect(expired.previewInvitation("expired-token-123456")).rejects.toMatchObject({
      name: "TeamInvitationError",
      reason: "expired",
    });
  });

  it("accepts a valid invitation and maps invalid/expired/used/conflict outcomes", async () => {
    const { service, hashPassword } = build();
    const user = await service.acceptInvitation({
      token: "valid-token-1234567890",
      name: "New User",
      password: "super-secure-password",
    });
    expect(hashPassword).toHaveBeenCalledWith("super-secure-password");
    expect(user).toEqual({
      id: "created-user",
      name: "New User",
      email: "newuser@example.com",
      role: "member",
    });

    await expect(
      service.acceptInvitation({
        token: "valid-token-1234567890",
        name: "New User",
        password: "elevenchars",
      }),
    ).rejects.toBeInstanceOf(TeamValidationError);

    const expired = build({
      acceptInvitation: vi.fn(async () => ({ status: "expired" as const })),
    }).service;
    await expect(
      expired.acceptInvitation({
        token: "expired-token-1234567890",
        name: "New User",
        password: "super-secure-password",
      }),
    ).rejects.toBeInstanceOf(TeamInvitationError);

    const conflict = build({
      acceptInvitation: vi.fn(async () => ({ status: "email_exists" as const })),
    }).service;
    await expect(
      conflict.acceptInvitation({
        token: "conflict-token-1234567890",
        name: "New User",
        password: "super-secure-password",
      }),
    ).rejects.toBeInstanceOf(TeamConflictError);
  });

  it("enforces last-admin guards on role change and user disable, and hashes reset passwords", async () => {
    const lastAdminRole = build({
      updateUserRole: vi.fn(async () => ({ status: "last_admin" as const })),
    }).service;
    await expect(
      lastAdminRole.updateRole({ userId: "admin-1", role: "member" }),
    ).rejects.toBeInstanceOf(TeamConflictError);

    const lastAdminDisable = build({
      disableUser: vi.fn(async () => ({ status: "last_admin" as const })),
    }).service;
    await expect(lastAdminDisable.disableUser("admin-1")).rejects.toBeInstanceOf(
      TeamConflictError,
    );

    const { service, repository, hashPassword } = build();
    await service.resetPassword({ userId: "user-1", newPassword: "new-strong-password" });
    expect(hashPassword).toHaveBeenCalledWith("new-strong-password");
    expect(repository.resetUserPassword).toHaveBeenCalledWith(
      "user-1",
      "hash:new-strong-password",
      NOW,
      expect.any(Function),
    );
  });
});
