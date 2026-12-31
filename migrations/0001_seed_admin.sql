-- Installs the first admin: username "admin", password "admin123", to be replaced at first sign-in.
-- Migrations run once, so a later deploy never restores this account or its password.
INSERT INTO user (id, name, email, email_verified, username, role, must_change_password)
VALUES ('installed-admin', 'Admin', 'admin@kctflare.invalid', 1, 'admin', 'admin', 1);
--> statement-breakpoint
INSERT INTO account (id, account_id, provider_id, user_id, password)
VALUES ('installed-admin', 'installed-admin', 'credential', 'installed-admin', '68fbbe6dd55984d10336742749b25368:6fff94b5f19b4f05de8f60db229a1f441f1ef90cb074fce0030485e8e78f0dcd7976a1d8c08ddf7129064d596c12b170ca8988295148e4107fd2e40fc11e2129');
