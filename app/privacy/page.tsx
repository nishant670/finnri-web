import type { Metadata } from "next";
import LegalPage from "@/app/components/LegalPage";

export const metadata: Metadata = {
    title: "Privacy Policy | Finnri",
    description: "How Finnri collects, uses, protects, and deletes personal and financial data.",
};

export default function PrivacyPolicyPage() {
    return (
        <LegalPage
            title="Privacy Policy"
            effectiveDate="23 December 2026"
            intro={<p>This policy explains what Finnri collects, why it is needed, when it is shared, and the choices available to you. It applies to Finnri&apos;s mobile app, web dashboard, and supporting services.</p>}
        >
            <section>
                <h2>1. Information we collect</h2>
                <ul>
                    <li><strong>Account information:</strong> username, email address or phone number, device identifier, sign-in method, and authentication-session records.</li>
                    <li><strong>Financial records you provide:</strong> transactions, account labels and balances, categories, tags, notes, budgets, subscriptions, split-ledger details, and uploaded attachments.</li>
                    <li><strong>AI capture inputs:</strong> text or voice you submit to create an editable transaction draft, together with technical usage totals needed to enforce trial credits and service limits.</li>
                    <li><strong>Support information:</strong> messages and details you choose to send when asking for help or providing feedback.</li>
                    <li><strong>Technical information:</strong> request timestamps, basic server logs, error information, and security events used to operate and protect the service.</li>
                    <li><strong>App and device information:</strong> which app or browser you use Finnri on. For the app: the phone&apos;s make and model, Android version, Finnri app version and build, and whether it is a phone or tablet. For the website: the browser, operating system, and whether it is a phone, tablet or computer, as your browser reports it. We record when each was first and last used.</li>
                    <li><strong>Crash reports:</strong> when the app or website fails, what went wrong and where in our code, the version you were using, your phone&apos;s model and Android version or your browser, and the screens opened just before. Before a report is sent, Finnri takes out the rupee amounts, email addresses, phone numbers and sign-in details it recognises. A report contains no screenshot and is not tied to your name or account; the app adds a random installation number.</li>
                </ul>
            </section>

            <section>
                <h2>2. How we use information</h2>
                <p>We use this information to authenticate you, store and display the records you confirm, calculate totals and deterministic insights, operate budgets and reminders, provide split-ledger features, process exports, answer support requests, prevent abuse, and maintain the security and reliability of Finnri.</p>
                <p className="mt-3">We use app and device information to help when you report a problem (for example, to see which app version you are on), to decide which phones and app versions to test and support, to count how many people use the app and the website, and to recognise Google Play&apos;s automated test devices so they are not counted as people. It is not used for advertising, and it is never sold or shared.</p>
                <p className="mt-3">We use crash reports only to find and fix faults. They are processed for us by Sentry, an error-monitoring service.</p>
                <p className="mt-3">Finnri does not connect to your bank, request bank passwords, move money, or automatically import bank activity.</p>
                <p className="mt-3">When enabled, Finnri uses Plausible Analytics for aggregate marketing-page and signup-funnel counts. Finnri sends only fixed event names, allow-listed page paths, and coarse sign-in or capture-method labels—never an account identifier, merchant, amount, note, or financial record. Plausible does not set analytics cookies or build a persistent user profile.</p>
                <p className="mt-3">The Finnri app records which steps you reach—for example that onboarding was finished, an entry was saved by voice, or the plans sheet was shown—so we can see where the app is hard to use. Each record is a fixed step name with at most one short label such as “voice” or “google”, tied to your account and stored on Finnri’s own servers. It never contains an amount, a merchant, a note or anything you typed, it is not shared with any analytics provider, and it is deleted with your account and after about thirteen months.</p>
            </section>

            <section>
                <h2>3. Voice and AI processing</h2>
                <p>Voice audio is held in memory only long enough to transcribe it. A parse request returns a draft and does not persist the parse attempt, raw transcript, provider prompt, or raw provider response. If you confirm a transaction, its source text may be stored as editable provenance with that transaction.</p>
                <p className="mt-3">AI inputs are sent to an AI service provider solely to transcribe audio or create the draft you requested. AI suggestions can be wrong; Finnri waits for your review before saving a transaction.</p>
            </section>

            <section>
                <h2>4. When information is shared</h2>
                <p>We do not sell your personal or financial data. We share information only with service providers needed to operate Finnri—such as hosting, database, authentication, email or messaging, AI-processing, and error-monitoring providers—or when required by law, necessary to protect users and the service, or connected with a business transfer subject to appropriate safeguards.</p>
                <p className="mt-3">Split records are private ledger entries in your account. Finnri does not transfer money when you add a friend to a split. If someone you add to a group already has a Finnri account, they receive an invitation to join it.</p>
                <p className="mt-3">If you allow notifications on your phone, they are delivered through Expo and Google Firebase Cloud Messaging. Those providers receive a device token and the notification&apos;s title and text, which can include an amount, a merchant, or a friend&apos;s name.</p>
                <p className="mt-3">The app may fetch small fixes to itself from Expo, the service we build it with. Expo receives the technical details needed to send the right fix, such as the app version, whether the phone runs Android or iOS, and a random installation number, but not your account or your records.</p>
            </section>

            <section>
                <h2>5. Storage and security</h2>
                <p>Production connections and stored records are encrypted in transit and at rest. Finnri also uses authenticated, user-owned API routes and expiring sessions to restrict access. No system is perfectly secure, so please use a strong device lock and do not share your sign-in codes or PIN.</p>
                <p className="mt-3">The web dashboard keeps you signed in with a secure, first-party session cookie that page scripts cannot read, and stores your basic profile (name, email or phone) in browser local storage so it can show it straight away. It does not currently use third-party advertising cookies.</p>
            </section>

            <section>
                <h2>6. Retention and deletion</h2>
                <p>We retain account and financial records while your account is active so Finnri can provide the service. You can edit or delete individual transactions. Deleting your Finnri account permanently removes the authenticated profile and its owned entries, accounts, budgets, subscriptions, split-ledger records, quick prompts, notifications, app and device records, and active authentication sessions from the service.</p>
                <p className="mt-3">Account deletion is available in the mobile app under Security &amp; Privacy. If you no longer have the app, use the <a href="/delete-account">public account-deletion request page</a>.</p>
            </section>

            <section>
                <h2>7. Your choices and rights</h2>
                <p>You may update your profile and records, export transaction views as CSV, withdraw from optional AI capture by using manual entry, turn notifications off in your phone&apos;s settings, sign out, or delete your account. Depending on applicable law, you may also request access, correction, erasure, or grievance handling for your personal data.</p>
                <p className="mt-3">India&apos;s data-protection framework and its phased commencement are published by the <a href="https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa?pageTitle=Digital-Personal-Data-Protection-Rules-2025" target="_blank" rel="noreferrer">Ministry of Electronics and Information Technology</a>.</p>
            </section>

            <section>
                <h2>8. Children</h2>
                <p>Finnri is not designed for children under 18. If you believe a child has provided personal data without appropriate authorisation, contact us so we can review and delete it.</p>
            </section>

            <section>
                <h2>9. Changes and contact</h2>
                <p>We may update this policy when the product or applicable requirements change. The effective date above will be updated, and material changes will be communicated through an appropriate product notice.</p>
                <p className="mt-3">For privacy questions, requests, or complaints, email <a href="mailto:support@finnri.app?subject=Finnri%20Privacy">support@finnri.app</a>.</p>
            </section>
        </LegalPage>
    );
}
