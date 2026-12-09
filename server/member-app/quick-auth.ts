import type { Router } from "express";
import type { Pool } from "pg";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { digest, fail } from "./store";
import {
  availableAccount,
  issueSession,
  passwordStamp,
  saveChallenge,
  consumeChallenge,
  credentialTransaction,
} from "./identity";
type Wrap = (run: (req: any, res: any) => Promise<any>) => any;
export function publicQuickAuth(
  router: Router,
  pool: Pool,
  origin: string,
  wrap: Wrap
) {
  const rpID = new URL(origin).hostname;
  router.post(
    "/auth/passkey/options",
    wrap(async (req, res) => {
      const options = await generateAuthenticationOptions({
        rpID,
        userVerification: "required",
      });
      await saveChallenge(pool, res, req.secure, options.challenge, "AUTH");
      res.json(options);
    })
  );
  router.post(
    "/auth/passkey/verify",
    wrap(async (req, res) => {
      const challenge = await consumeChallenge(pool, req, "AUTH");
      const id = z.string().max(1500).parse(req.body?.id);
      const credential = (
        await pool.query("SELECT * FROM gym_member_app_passkeys WHERE id=$1", [
          id,
        ])
      ).rows[0];
      if (!credential)
        fail("Passkey sign-in was not verified. Use your password.", 401);
      const account = await availableAccount(pool, credential.account_id);
      if (credential.password_stamp !== passwordStamp(account))
        fail("Sign in with your password and enroll this passkey again.", 401);
      const verified = await verifyAuthenticationResponse({
        response: req.body,
        expectedChallenge: challenge.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
        credential: {
          id: credential.id,
          publicKey: new Uint8Array(credential.public_key),
          counter: Number(credential.counter),
          transports: credential.transports,
        },
      });
      if (!verified.verified)
        fail("Passkey sign-in was not verified. Use your password.", 401);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const current = await availableAccount(
          client,
          credential.account_id,
          true
        );
        if (passwordStamp(current) !== credential.password_stamp)
          fail("Credentials changed. Use your password.", 401);
        const updated = await client.query(
          "UPDATE gym_member_app_passkeys SET counter=$1 WHERE id=$2 AND counter=$3",
          [verified.authenticationInfo.newCounter, id, credential.counter]
        );
        if (!updated.rowCount)
          fail("This passkey was already used. Try again.", 409);
        const value = await issueSession(client, current, req, res);
        await client.query("COMMIT");
        res.json(value);
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    })
  );
  router.post(
    "/auth/device",
    wrap(async (req, res) => {
      const { token, stagedRotation } = z
        .object({
          token: z.string().min(40).max(150),
          stagedRotation: z.literal(true).optional(),
        })
        .strict()
        .parse(req.body);
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const old = (
          await client.query(
            "SELECT * FROM gym_member_app_devices WHERE token_hash=$1 AND expires_at>now() FOR UPDATE",
            [digest(token)]
          )
        ).rows[0];
        if (!old) fail("Device sign-in expired. Use your password.", 401);
        const account = await availableAccount(
          client,
          old.account_id,
          true,
          true
        );
        if (old.password_stamp !== passwordStamp(account))
          fail("Credentials changed. Use your password.", 401);
        const next = randomBytes(32).toString("base64url");
        if (stagedRotation) {
          // Permit retry after a lost response or failed vault write; acknowledgement revokes it immediately.
          await client.query(
            "UPDATE gym_member_app_devices SET expires_at=LEAST(expires_at,now()+interval '3 minutes') WHERE token_hash=$1",
            [digest(token)]
          );
        } else {
          await client.query(
            "DELETE FROM gym_member_app_devices WHERE token_hash=$1",
            [digest(token)]
          );
        }
        await client.query(
          "INSERT INTO gym_member_app_devices(token_hash,account_id,password_stamp,expires_at) VALUES($1,$2,$3,$4)",
          [
            digest(next),
            account.id,
            passwordStamp(account),
            new Date(Date.now() + 30 * 86400000),
          ]
        );
        const value = await issueSession(client, account, req, res, true);
        await client.query("COMMIT");
        res.json({ ...value, deviceToken: next });
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    })
  );
}
export function protectedQuickAuth(
  router: Router,
  pool: Pool,
  origin: string,
  wrap: Wrap
) {
  const rpID = new URL(origin).hostname;
  router.get(
    "/security",
    wrap(async (req, res) => {
      const account = await availableAccount(pool, req.account.id, false, true),
        stamp = passwordStamp(account);
      const passkeys = await pool.query(
        "SELECT COUNT(*)::integer n FROM gym_member_app_passkeys WHERE account_id=$1 AND password_stamp=$2",
        [account.id, stamp]
      );
      const devices = await pool.query(
        "SELECT COUNT(*)::integer n FROM gym_member_app_devices WHERE account_id=$1 AND password_stamp=$2 AND expires_at>now()",
        [account.id, stamp]
      );
      res.json({ passkeys: passkeys.rows[0].n, devices: devices.rows[0].n });
    })
  );
  router.post(
    "/security/passkey/options",
    wrap(async (req, res) => {
      const account = await availableAccount(pool, req.account.id),
        credentials = (
          await pool.query(
            "SELECT id,transports FROM gym_member_app_passkeys WHERE account_id=$1",
            [account.id]
          )
        ).rows;
      const options = await generateRegistrationOptions({
        rpName: "Mullaji Gym",
        rpID,
        userID: new TextEncoder().encode(String(account.id)),
        userName: account.login,
        attestationType: "none",
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "required",
          authenticatorAttachment: "platform",
        },
        excludeCredentials: credentials,
      });
      await saveChallenge(
        pool,
        res,
        req.secure,
        options.challenge,
        "REGISTER",
        account.id
      );
      res.json(options);
    })
  );
  router.post(
    "/security/passkey/verify",
    wrap(async (req, res) => {
      const challenge = await consumeChallenge(pool, req, "REGISTER");
      if (challenge.account_id !== req.account.id)
        fail("This challenge belongs to a different account.", 403);
      const verified = await verifyRegistrationResponse({
        response: req.body,
        expectedChallenge: challenge.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
      });
      if (!verified.verified || !verified.registrationInfo)
        fail("This passkey could not be verified.", 400);
      const c = verified.registrationInfo.credential;
      await credentialTransaction(pool, req, async (client, account) => {
        await client.query(
          "INSERT INTO gym_member_app_passkeys(id,account_id,public_key,counter,transports,password_stamp) VALUES($1,$2,$3,$4,$5::jsonb,$6)",
          [
            c.id,
            account.id,
            Buffer.from(c.publicKey),
            c.counter,
            JSON.stringify(c.transports || []),
            passwordStamp(account),
          ]
        );
      });
      res.json({ verified: true });
    })
  );
  router.post(
    "/security/device",
    wrap(async (req, res) => {
      const token = randomBytes(32).toString("base64url");
      const accountId = await credentialTransaction(
        pool,
        req,
        async (client, account) => {
          await client.query(
            "INSERT INTO gym_member_app_devices(token_hash,account_id,password_stamp,expires_at) VALUES($1,$2,$3,$4)",
            [
              digest(token),
              account.id,
              passwordStamp(account),
              new Date(Date.now() + 30 * 86400000),
            ]
          );
          return String(account.id);
        },
        true
      );
      res.json({ token, accountId });
    })
  );
  router.post(
    "/security/device/revoke",
    wrap(async (req, res) => {
      const { token } = z
        .object({ token: z.string().min(40).max(150) })
        .strict()
        .parse(req.body);
      await pool.query(
        "DELETE FROM gym_member_app_devices WHERE token_hash=$1 AND account_id=$2",
        [digest(token), req.account.id]
      );
      res.json({ ok: true });
    })
  );
  router.delete(
    "/security/quick-signin",
    wrap(async (req, res) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          "DELETE FROM gym_member_app_passkeys WHERE account_id=$1",
          [req.account.id]
        );
        await client.query(
          "DELETE FROM gym_member_app_devices WHERE account_id=$1",
          [req.account.id]
        );
        await client.query("COMMIT");
        res.json({ ok: true });
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    })
  );
}
