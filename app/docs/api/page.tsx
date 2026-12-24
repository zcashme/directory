import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "API Documentation - Zcash.me",
  description: "API documentation for Zcash.me directory.",
};

export default function ApiDocsPage() {
  return (
    <div className="min-h-screen bg-[#f6efe6] text-gray-900">
      <div className="max-w-4xl mx-auto p-6">
        <div className="mb-6">
          <Link href="/" className="text-[var(--color-brand-blue)] hover:underline">&larr; Back to Home</Link>
        </div>

        <h1 className="text-3xl font-bold mb-2 text-gray-900">API Documentation</h1>
        <p className="text-gray-600 mb-8">Reference for the Zcash.me directory API.</p>

        {/* Table of Contents */}
        <nav className="mb-10 p-4 bg-white/50 rounded-lg border border-gray-200">
          <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wider mb-3">Contents</h2>
          <ul className="space-y-2 text-sm">
            <li><a href="#directory-api" className="text-[var(--color-brand-blue)] hover:underline">Directory API</a></li>
            <li><a href="#verification-api" className="text-[var(--color-brand-blue)] hover:underline">Profile verification</a></li>
          </ul>
        </nav>

        {/* Directory API Section */}
        <section id="directory-api" className="mb-12">
          <h2 className="text-2xl font-semibold mb-4 text-gray-900">Directory API</h2>
          <p className="text-gray-700 mb-6">
            The Directory API provides access to Zcash.me user profiles, addresses, and verified social links.
            No API key is needed. Errors return <code>{`{ "error": "not_found" }`}</code> with a matching HTTP status.
          </p>

          <div className="space-y-6">
            {/* Lookup */}
            <div className="p-4 bg-white rounded-lg border border-gray-200">
              <h3 className="font-semibold text-gray-900 mb-2">
                <span className="text-green-600 font-mono text-sm">GET</span>{" "}
                <code className="text-sm bg-gray-100 px-2 py-1 rounded">/api/lookup/{"{username}"}</code>
              </h3>
              <p className="text-sm text-gray-600 mb-3">Get one profile by username: Zcash address, verification status and verified links. Cached for 5 minutes. Warn before sending if <code>address_verified</code> is false.</p>
              <details className="text-sm">
                <summary className="cursor-pointer text-[var(--color-brand-blue)] hover:underline">Response</summary>
                <pre className="mt-2 p-3 bg-gray-900 text-gray-100 rounded overflow-x-auto">
{`{
  "username": "alice",
  "display_name": "Alice",
  "address": "u1...",
  "address_verified": true,
  "zns_active": false,
  "last_verified_at": "2025-10-23T10:58:54.721199+00:00",
  "bio": "Zcash enthusiast",
  "location": "New York",
  "profile_image_url": "https://...",
  "links": [
    { "platform": "X", "label": "alice", "url": "https://x.com/alice" }
  ]
}`}
                </pre>
              </details>
            </div>

            {/* Directory */}
            <div className="p-4 bg-white rounded-lg border border-gray-200">
              <h3 className="font-semibold text-gray-900 mb-2">
                <span className="text-green-600 font-mono text-sm">GET</span>{" "}
                <code className="text-sm bg-gray-100 px-2 py-1 rounded">/api/directory?q={"{query}"}&limit=25</code>
              </h3>
              <p className="text-sm text-gray-600 mb-3">Search by name or social handle, or leave out <code>q</code> to browse. Cached for 30 seconds.</p>
              <ul className="list-disc pl-5 space-y-1 text-sm text-gray-600 mb-3">
                <li><code>limit</code>: results per page, 1 to 100. Default 25.</li>
                <li><code>verified_only=true</code>: only profiles with a verified address.</li>
                <li><code>cursor</code>: pass <code>next_cursor</code> from the last page to get the next one when browsing.</li>
              </ul>
              <details className="text-sm">
                <summary className="cursor-pointer text-[var(--color-brand-blue)] hover:underline">Response</summary>
                <pre className="mt-2 p-3 bg-gray-900 text-gray-100 rounded overflow-x-auto">
{`{
  "results": [
    {
      "username": "john",
      "slug": "john-621",
      "display_name": "John",
      "address": "u1...",
      "address_verified": true,
      "verified_at": "2025-10-23T10:58:54.721199+00:00",
      "bio": "Zcash enthusiast",
      "nearest_city_name": "New York",
      "profile_image_url": "https://...",
      "zns_active": false,
      "zns_name": null,
      "authenticated_links": [
        { "id": 1, "platform": "X", "label": "john", "url": "https://x.com/john", "is_verified": true }
      ],
      "unauthenticated_links": []
    }
  ],
  "next_cursor": "eyJuYW1lIjoi..."
}`}
                </pre>
              </details>
              <p className="mt-3 text-sm text-gray-600">Several profiles can share a <code>username</code> here. <code>slug</code> is unique.</p>
            </div>

            {/* Social */}
            <div className="p-4 bg-white rounded-lg border border-gray-200">
              <h3 className="font-semibold text-gray-900 mb-2">
                <span className="text-green-600 font-mono text-sm">GET</span>{" "}
                <code className="text-sm bg-gray-100 px-2 py-1 rounded">/api/social?platform=x&handle={"{handle}"}</code>
              </h3>
              <p className="text-sm text-gray-600 mb-3">Find a Zcash address by verified social media handle. Cached for 5 minutes. For Discord, use the last part of the profile URL, not the display name. Returns 409 <code>ambiguous_handle</code> if profiles with different addresses have verified the same handle. Warn before sending if <code>address_verified</code> is false.</p>
              <p className="text-xs text-gray-500">Supported platforms: x, twitter, github, instagram, reddit, linkedin, discord, tiktok, bluesky, mastodon, snapchat, telegram</p>
            </div>
          </div>
        </section>

        {/* Profile Verification Section */}
        <section id="verification-api" className="mb-12">
          <h2 className="text-2xl font-semibold mb-4 text-gray-900">Profile verification</h2>
          <p className="text-gray-700 mb-6">
            Prove that a user controls a profile&apos;s wallet, then save their edits. Call{" "}
            <code>POST /api/profile/verification</code> twice, with JSON. No API key is needed.
          </p>

          <div className="space-y-6">
            {/* Start */}
            <div className="p-4 bg-white rounded-lg border border-gray-200">
              <h3 className="font-semibold text-gray-900 mb-2">1. Start</h3>
              <p className="text-sm text-gray-600 mb-3">
                Send the part after <code>zcash.me/</code>. That is <code>username</code> from lookup, or <code>slug</code> from directory.
              </p>
              <pre className="p-3 bg-gray-900 text-gray-100 rounded overflow-x-auto text-sm">
{`{ "username": "john-621" }

// Response
{
  "ok": true,
  "data": {
    "sessionId": "4821937560214873",
    "profileId": 621,
    "memo": "DO NOT MODIFY:{zvs/4821937560214873,u1...}",
    "uri": "zcash:u1...?amount=0.002&memo=..."
  }
}`}
              </pre>
              <p className="mt-3 text-sm text-gray-600">
                Pay <code>uri</code> without changing the memo. A 6-digit code is then sent to the profile&apos;s own address.
              </p>
            </div>

            {/* Confirm */}
            <div className="p-4 bg-white rounded-lg border border-gray-200">
              <h3 className="font-semibold text-gray-900 mb-2">2. Confirm</h3>
              <p className="text-sm text-gray-600 mb-3">
                Send the code and only the fields to change: <code>display_name</code>, <code>bio</code>,{" "}
                <code>nearest_city_name</code> or <code>address</code>. Display names can have up to 32 characters and bios up to 100. If an edit is refused, nothing is saved and the same code still works. Without <code>edits</code>, the address is only marked as verified.
              </p>
              <pre className="p-3 bg-gray-900 text-gray-100 rounded overflow-x-auto text-sm">
{`{
  "sessionId": "4821937560214873",
  "code": "123456",
  "edits": { "bio": "New bio" }
}

// Response
{ "ok": true, "data": { "status": "verified" } }`}
              </pre>
              <p className="mt-3 text-sm font-semibold text-red-700">
                Sending an empty <code>name</code> in <code>edits</code> deletes the profile.
              </p>
            </div>

            {/* Errors */}
            <div className="p-4 bg-white rounded-lg border border-gray-200">
              <h3 className="font-semibold text-gray-900 mb-2">Errors</h3>
              <pre className="p-3 bg-gray-900 text-gray-100 rounded overflow-x-auto text-sm">
{`{
  "ok": false,
  "error": "Invalid verification code.",
  "data": { "status": "invalid_code", "attemptsLeft": 9 }
}`}
              </pre>
              <ul className="mt-3 list-disc pl-5 space-y-1 text-sm text-gray-600">
                <li><code>invalid_code</code>: wrong code. <code>attemptsLeft</code> says how many tries remain.</li>
                <li><code>expired</code>: the session is unknown, used or over 1 hour old. Start again.</li>
                <li><code>invalid</code>: bad input or a rejected edit. Fix the edit and send the same code again.</li>
                <li><code>not_found</code>: no profile has that username.</li>
                <li><code>locked</code>: too many attempts. Try again later.</li>
                <li><code>error</code>: a temporary problem. Try again.</li>
                <li><code>verified</code> with <code>&quot;ok&quot;: false</code>: the profile was saved, but some links were not.</li>
              </ul>
              <p className="mt-3 text-sm text-gray-600">
                Limits: 10 codes per hour per profile, 100 codes per day per IP address, and 30 new sessions per hour per IP address.
              </p>
            </div>
          </div>
        </section>

        {/* Footer note */}
        <div className="mt-12 pt-6 border-t border-gray-200 text-sm text-gray-500">
          <p>
            For questions, contact:{" "}
            <a href="mailto:james@zcash.me" className="text-[var(--color-brand-blue)] hover:underline">james@zcash.me</a>
          </p>
        </div>
      </div>
    </div>
  );
}
