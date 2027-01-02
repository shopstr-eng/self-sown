-- Nostr Event Caching Database Schema

-- Products table (kind 30402 - listings)
CREATE TABLE IF NOT EXISTS product_events (
    id TEXT PRIMARY KEY,
    pubkey TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    kind INTEGER NOT NULL,
    tags JSONB NOT NULL,
    content TEXT NOT NULL,
    sig TEXT NOT NULL,
    cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT product_events_kind_check CHECK (kind = 30402)
);

CREATE INDEX IF NOT EXISTS idx_product_events_pubkey ON product_events(pubkey);
CREATE INDEX IF NOT EXISTS idx_product_events_created_at ON product_events(created_at DESC);

ALTER TABLE product_events ADD COLUMN IF NOT EXISTS d_tag TEXT;
ALTER TABLE product_events ADD COLUMN IF NOT EXISTS title_slug TEXT;
CREATE INDEX IF NOT EXISTS idx_product_events_title_slug
  ON product_events(title_slug) WHERE title_slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_product_events_pubkey_title_slug
  ON product_events(pubkey, title_slug) WHERE title_slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_product_events_pubkey_d_tag_created
  ON product_events(pubkey, d_tag, created_at DESC, id DESC);

CREATE OR REPLACE FUNCTION product_events_d_tag_from_tags(p_tags jsonb, p_id text)
RETURNS text
LANGUAGE plpgsql
AS $dtag$
DECLARE
  v_d text;
BEGIN
  SELECT elem->>1 INTO v_d
  FROM jsonb_array_elements(p_tags) elem
  WHERE elem->>0 = 'd'
  LIMIT 1;
  RETURN COALESCE(v_d, p_id);
EXCEPTION WHEN OTHERS THEN
  RETURN p_id;
END;
$dtag$;

CREATE OR REPLACE FUNCTION product_events_title_slug_from_tags(p_tags jsonb)
RETURNS text
LANGUAGE plpgsql
AS $slug$
DECLARE
  v_title text;
  v_slug text;
  v_ws text;
BEGIN
  SELECT elem->>1 INTO v_title
  FROM jsonb_array_elements(p_tags) elem
  WHERE elem->>0 = 'title'
  LIMIT 1;
  IF v_title IS NULL OR v_title = '' THEN
    RETURN NULL;
  END IF;
  v_ws := '[' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13)
    || chr(32) || chr(160) || chr(5760)
    || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196)
    || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201)
    || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287)
    || chr(12288) || chr(65279)
    || ']';
  v_slug := regexp_replace(v_title, '^' || v_ws || '+|' || v_ws || '+$', '', 'g');
  v_slug := translate(v_slug, '#?&/\%=+<>{}|^~[]`@!$*()"'';:,', '');
  v_slug := regexp_replace(v_slug, v_ws || '+', '-', 'g');
  v_slug := regexp_replace(v_slug, '-+', '-', 'g');
  v_slug := regexp_replace(v_slug, '^-|-$', '', 'g');
  RETURN NULLIF(v_slug, '');
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$slug$;

CREATE OR REPLACE FUNCTION product_events_sync_listing_keys()
RETURNS trigger
LANGUAGE plpgsql
AS $sync$
BEGIN
  NEW.d_tag := product_events_d_tag_from_tags(NEW.tags, NEW.id);
  NEW.title_slug := product_events_title_slug_from_tags(NEW.tags);
  RETURN NEW;
END;
$sync$;

DROP TRIGGER IF EXISTS product_events_sync_listing_keys ON product_events;
CREATE TRIGGER product_events_sync_listing_keys
  BEFORE INSERT OR UPDATE OF tags, id ON product_events
  FOR EACH ROW EXECUTE FUNCTION product_events_sync_listing_keys();

-- Long-form / blog posts table (kind 30023 - NIP-23, addressable per d-tag)
CREATE TABLE IF NOT EXISTS long_form_events (
    id TEXT PRIMARY KEY,
    pubkey TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    kind INTEGER NOT NULL,
    tags JSONB NOT NULL,
    content TEXT NOT NULL,
    sig TEXT NOT NULL,
    cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT long_form_events_kind_check CHECK (kind = 30023)
);

CREATE INDEX IF NOT EXISTS idx_long_form_events_pubkey ON long_form_events(pubkey);
CREATE INDEX IF NOT EXISTS idx_long_form_events_created_at ON long_form_events(created_at DESC);

-- Drafts + scheduled blog posts. These hold a pre-signed kind:30023 event that
-- has NOT been broadcast to relays yet: a `draft` waits indefinitely, a
-- `scheduled` post is published (and optionally emailed) by the cron at
-- `scheduled_at`. One entry per addressable post (pubkey, d_tag).
CREATE TABLE IF NOT EXISTS scheduled_blog_posts (
    id SERIAL PRIMARY KEY,
    pubkey TEXT NOT NULL,
    d_tag TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    event_id TEXT NOT NULL,
    signed_event JSONB NOT NULL,
    scheduled_at BIGINT,
    send_as_email BOOLEAN NOT NULL DEFAULT FALSE,
    title TEXT NOT NULL DEFAULT '',
    summary TEXT,
    processing_at BIGINT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (pubkey, d_tag)
);

CREATE INDEX IF NOT EXISTS idx_scheduled_blog_posts_pubkey ON scheduled_blog_posts(pubkey);
CREATE INDEX IF NOT EXISTS idx_scheduled_blog_posts_due ON scheduled_blog_posts(status, scheduled_at);

-- Reviews table (kind 31555)
CREATE TABLE IF NOT EXISTS review_events (
    id TEXT PRIMARY KEY,
    pubkey TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    kind INTEGER NOT NULL,
    tags JSONB NOT NULL,
    content TEXT NOT NULL,
    sig TEXT NOT NULL,
    cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT review_events_kind_check CHECK (kind = 31555)
);

CREATE INDEX IF NOT EXISTS idx_review_events_pubkey ON review_events(pubkey);

-- Comment/reply events table (kind 1111 - NIP-22)
CREATE TABLE IF NOT EXISTS comment_events (
    id TEXT PRIMARY KEY,
    pubkey TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    kind INTEGER NOT NULL,
    tags JSONB NOT NULL,
    content TEXT NOT NULL,
    sig TEXT NOT NULL,
    cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT comment_events_kind_check CHECK (kind = 1111)
);

CREATE INDEX IF NOT EXISTS idx_comment_events_pubkey ON comment_events(pubkey);

-- Messages table (kind 1059 - gift wrapped DM)
CREATE TABLE IF NOT EXISTS message_events (
    id TEXT PRIMARY KEY,
    pubkey TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    kind INTEGER NOT NULL,
    tags JSONB NOT NULL,
    content TEXT NOT NULL,
    sig TEXT NOT NULL,
    cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT message_events_kind_check CHECK (kind = 1059)
);

ALTER TABLE message_events ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT FALSE;
ALTER TABLE message_events ADD COLUMN IF NOT EXISTS order_status TEXT DEFAULT NULL;
ALTER TABLE message_events ADD COLUMN IF NOT EXISTS order_id TEXT DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_message_events_is_read ON message_events(is_read);
CREATE INDEX IF NOT EXISTS idx_message_events_order_id ON message_events(order_id);
CREATE INDEX IF NOT EXISTS idx_message_events_pubkey ON message_events(pubkey);
CREATE INDEX IF NOT EXISTS idx_message_events_created_at ON message_events(created_at DESC);

CREATE TABLE IF NOT EXISTS seller_order_states (
    seller_pubkey TEXT NOT NULL,
    order_id TEXT NOT NULL,
    buyer_pubkey TEXT,
    source_message_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    version INTEGER NOT NULL DEFAULT 0,
    last_transition_id TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (seller_pubkey, order_id),
    UNIQUE (seller_pubkey, source_message_id),
    CONSTRAINT seller_order_states_status_check
      CHECK (status IN ('pending', 'confirmed', 'shipped', 'completed', 'canceled'))
);

CREATE INDEX IF NOT EXISTS idx_seller_order_states_buyer
  ON seller_order_states(buyer_pubkey, order_id);

CREATE TABLE IF NOT EXISTS seller_order_status_transitions (
    seller_pubkey TEXT NOT NULL,
    order_id TEXT NOT NULL,
    transition_id TEXT NOT NULL,
    actor_pubkey TEXT NOT NULL,
    previous_status TEXT NOT NULL,
    next_status TEXT NOT NULL,
    order_version INTEGER NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (seller_pubkey, order_id, transition_id),
    FOREIGN KEY (seller_pubkey, order_id)
      REFERENCES seller_order_states(seller_pubkey, order_id)
      ON DELETE CASCADE
);

-- Profile events (kind 0 - user profile, kind 30019 - shop profile)
CREATE TABLE IF NOT EXISTS profile_events (
    id TEXT PRIMARY KEY,
    pubkey TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    kind INTEGER NOT NULL,
    tags JSONB NOT NULL,
    content TEXT NOT NULL,
    sig TEXT NOT NULL,
    cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT profile_events_kind_check CHECK (kind IN (0, 30019))
);

CREATE INDEX IF NOT EXISTS idx_profile_events_pubkey ON profile_events(pubkey);
CREATE INDEX IF NOT EXISTS idx_profile_events_kind ON profile_events(kind);

-- Normalized profile-name slug for the indexed marketplace slug lookup,
-- maintained by trigger. Mirrors profileNameToSlug in utils/db/db-service.ts
-- (trim, strip URL-unsafe punctuation, whitespace runs to single dashes,
-- collapse dashes, strip edge dashes). Malformed JSON or a missing/non-string
-- name yields NULL, which never matches a slug lookup. Keep in sync with the
-- DDL in initializeTables (utils/db/db-service.ts).
ALTER TABLE profile_events ADD COLUMN IF NOT EXISTS name_slug TEXT;
CREATE INDEX IF NOT EXISTS idx_profile_events_name_slug
  ON profile_events(name_slug) WHERE kind = 0 AND name_slug IS NOT NULL;

CREATE OR REPLACE FUNCTION profile_name_slug_from_content(p_content text)
RETURNS text
LANGUAGE plpgsql
AS $slug$
DECLARE
  v_content jsonb;
  v_name text;
  v_slug text;
  -- JS \s equivalent, built from chr() because Postgres \s is
  -- locale-dependent and misses most of these under C.UTF-8.
  v_ws text;
BEGIN
  v_content := p_content::jsonb;
  IF jsonb_typeof(v_content -> 'name') IS DISTINCT FROM 'string' THEN
    RETURN NULL;
  END IF;
  v_name := v_content ->> 'name';
  v_ws := '[' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13)
    || chr(32) || chr(160) || chr(5760)
    || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196)
    || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201)
    || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287)
    || chr(12288) || chr(65279)
    || ']';
  v_slug := regexp_replace(v_name, '^' || v_ws || '+|' || v_ws || '+$', '', 'g');
  v_slug := translate(v_slug, '#?&/\%=+<>{}|^~[]`@!$*()"'';:,', '');
  v_slug := regexp_replace(v_slug, v_ws || '+', '-', 'g');
  v_slug := regexp_replace(v_slug, '-+', '-', 'g');
  v_slug := regexp_replace(v_slug, '^-|-$', '', 'g');
  RETURN NULLIF(v_slug, '');
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$slug$;

CREATE OR REPLACE FUNCTION profile_events_sync_name_slug()
RETURNS trigger
LANGUAGE plpgsql
AS $sync$
BEGIN
  IF NEW.kind = 0 THEN
    NEW.name_slug := profile_name_slug_from_content(NEW.content);
  ELSE
    NEW.name_slug := NULL;
  END IF;
  RETURN NEW;
END;
$sync$;

DROP TRIGGER IF EXISTS profile_events_sync_name_slug ON profile_events;
CREATE TRIGGER profile_events_sync_name_slug
  BEFORE INSERT OR UPDATE OF content, kind ON profile_events
  FOR EACH ROW EXECUTE FUNCTION profile_events_sync_name_slug();

-- Wallet events (kind 7375 - proofs, kind 7376 - spending history, kind 17375 - wallet config, kind 37375 - wallet state)
CREATE TABLE IF NOT EXISTS wallet_events (
    id TEXT PRIMARY KEY,
    pubkey TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    kind INTEGER NOT NULL,
    tags JSONB NOT NULL,
    content TEXT NOT NULL,
    sig TEXT NOT NULL,
    cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT wallet_events_kind_check CHECK (kind IN (7375, 7376, 17375, 37375))
);

CREATE INDEX IF NOT EXISTS idx_wallet_events_pubkey ON wallet_events(pubkey);
CREATE INDEX IF NOT EXISTS idx_wallet_events_kind ON wallet_events(kind);

-- Community events (kind 34550 - community definition, kind 1111 - posts, kind 4550 - approvals)
CREATE TABLE IF NOT EXISTS community_events (
    id TEXT PRIMARY KEY,
    pubkey TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    kind INTEGER NOT NULL,
    tags JSONB NOT NULL,
    content TEXT NOT NULL,
    sig TEXT NOT NULL,
    cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT community_events_kind_check CHECK (kind IN (34550, 1111, 4550))
);

CREATE INDEX IF NOT EXISTS idx_community_events_pubkey ON community_events(pubkey);
CREATE INDEX IF NOT EXISTS idx_community_events_kind ON community_events(kind);

-- Relay/config events (kind 10002 - relays, kind 10063 - blossom servers, kind 30405 - cart/saved)
CREATE TABLE IF NOT EXISTS config_events (
    id TEXT PRIMARY KEY,
    pubkey TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    kind INTEGER NOT NULL,
    tags JSONB NOT NULL,
    content TEXT NOT NULL,
    sig TEXT NOT NULL,
    cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT config_events_kind_check CHECK (kind IN (10002, 10063, 30405))
);

CREATE INDEX IF NOT EXISTS idx_config_events_pubkey ON config_events(pubkey);
CREATE INDEX IF NOT EXISTS idx_config_events_kind ON config_events(kind);

-- Discount codes table
CREATE TABLE IF NOT EXISTS discount_codes (
    id SERIAL PRIMARY KEY,
    code TEXT NOT NULL,
    pubkey TEXT NOT NULL,
    discount_percentage DECIMAL(5,2) NOT NULL CHECK (discount_percentage > 0 AND discount_percentage <= 100),
    expiration BIGINT,
    max_uses INTEGER DEFAULT NULL,
    times_used INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(code, pubkey)
);

CREATE INDEX IF NOT EXISTS idx_discount_codes_pubkey ON discount_codes(pubkey);
CREATE INDEX IF NOT EXISTS idx_discount_codes_code ON discount_codes(code);

-- Failed relay publish tracking table
CREATE TABLE IF NOT EXISTS failed_relay_publishes (
    event_id TEXT PRIMARY KEY,
    event_data TEXT,
    relays TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    retry_count INTEGER DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_failed_relay_publishes_created_at ON failed_relay_publishes(created_at ASC);
CREATE INDEX IF NOT EXISTS idx_failed_relay_publishes_retry_count ON failed_relay_publishes(retry_count);

-- Signups table
CREATE TABLE IF NOT EXISTS signups (
  id SERIAL PRIMARY KEY,
  contact VARCHAR(255) NOT NULL UNIQUE,
  contact_type VARCHAR(10) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS email_auth (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  pubkey VARCHAR(64) NOT NULL,
  encrypted_nsec TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS oauth_auth (
  id SERIAL PRIMARY KEY,
  provider VARCHAR(50) NOT NULL,
  provider_user_id VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL,
  pubkey VARCHAR(64) NOT NULL,
  encrypted_nsec TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(provider, provider_user_id)
);

-- Notification emails for buyers and sellers
CREATE TABLE IF NOT EXISTS notification_emails (
    id SERIAL PRIMARY KEY,
    pubkey TEXT,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('buyer', 'seller')),
    order_id TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_notification_emails_pubkey ON notification_emails(pubkey);
CREATE INDEX IF NOT EXISTS idx_notification_emails_order_id ON notification_emails(order_id);
CREATE INDEX IF NOT EXISTS idx_notification_emails_role ON notification_emails(role);

-- MCP API Keys table
CREATE TABLE IF NOT EXISTS mcp_api_keys (
    id SERIAL PRIMARY KEY,
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    pubkey TEXT NOT NULL,
    permissions TEXT NOT NULL DEFAULT 'read' CHECK (permissions IN ('read', 'read_write', 'full_access')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_used_at TIMESTAMP,
    is_active BOOLEAN DEFAULT TRUE,
    encrypted_nsec TEXT
);

CREATE INDEX IF NOT EXISTS idx_mcp_api_keys_key_hash ON mcp_api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_mcp_api_keys_pubkey ON mcp_api_keys(pubkey);

-- MCP Orders table
CREATE TABLE IF NOT EXISTS mcp_orders (
    id SERIAL PRIMARY KEY,
    order_id TEXT NOT NULL UNIQUE,
    api_key_id INTEGER REFERENCES mcp_api_keys(id),
    buyer_pubkey TEXT NOT NULL,
    seller_pubkey TEXT NOT NULL,
    product_id TEXT NOT NULL,
    product_title TEXT,
    quantity INTEGER NOT NULL DEFAULT 1,
    amount_total NUMERIC(12,2) NOT NULL,
    currency TEXT NOT NULL DEFAULT 'usd',
    buyer_email TEXT,
    shipping_address JSONB,
    payment_intent_id TEXT,
    payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'processing', 'paid', 'failed', 'refunded')),
    order_status TEXT NOT NULL DEFAULT 'pending' CHECK (order_status IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_mcp_orders_order_id ON mcp_orders(order_id);
CREATE INDEX IF NOT EXISTS idx_mcp_orders_buyer_pubkey ON mcp_orders(buyer_pubkey);
CREATE INDEX IF NOT EXISTS idx_mcp_orders_seller_pubkey ON mcp_orders(seller_pubkey);
CREATE INDEX IF NOT EXISTS idx_mcp_orders_api_key_id ON mcp_orders(api_key_id);

-- MCP Request Proofs table (replay protection for signed Nostr auth proofs)
CREATE TABLE IF NOT EXISTS mcp_request_proofs (
    event_id TEXT NOT NULL,
    pubkey TEXT NOT NULL,
    action TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (event_id)
);

CREATE INDEX IF NOT EXISTS idx_mcp_request_proofs_created_at ON mcp_request_proofs(created_at);

-- Agent feedback from the MCP report_issue tool. Secrets/PII are stripped
-- before insert. Reviewed by admins; never emailed from this table.
CREATE TABLE IF NOT EXISTS mcp_agent_feedback (
    id SERIAL PRIMARY KEY,
    report_type TEXT NOT NULL CHECK (report_type IN ('bug', 'feature_request', 'gave_up')),
    attempted TEXT NOT NULL,
    happened TEXT NOT NULL,
    why_needed TEXT,
    how_used TEXT,
    tool_name TEXT,
    error_text TEXT,
    api_key_id INTEGER,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_mcp_agent_feedback_created_at ON mcp_agent_feedback(created_at);
CREATE INDEX IF NOT EXISTS idx_mcp_agent_feedback_type ON mcp_agent_feedback(report_type);

-- UCP (Universal Commerce Protocol) checkout sessions: a thin, agent-facing
-- wrapper around a real order created by the shared order engine. Holds the
-- resulting payment descriptor + a messages[] timeline; live status is
-- reconciled against mcp_orders.payment_status on read (no parallel state machine).
CREATE TABLE IF NOT EXISTS ucp_checkout_sessions (
    id TEXT PRIMARY KEY,
    api_key_id INTEGER REFERENCES mcp_api_keys(id),
    buyer_pubkey TEXT NOT NULL,
    seller_pubkey TEXT NOT NULL,
    product_id TEXT NOT NULL,
    mcp_order_id TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'incomplete' CHECK (status IN ('incomplete','ready_for_complete','complete_in_progress','completed','requires_escalation','canceled')),
    payment_method TEXT NOT NULL,
    amount_total NUMERIC(12,2) NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'usd',
    request JSONB,
    quote JSONB,
    payment JSONB,
    messages JSONB NOT NULL DEFAULT '[]'::jsonb,
    error TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ucp_checkout_sessions_buyer ON ucp_checkout_sessions(buyer_pubkey);
CREATE INDEX IF NOT EXISTS idx_ucp_checkout_sessions_order ON ucp_checkout_sessions(mcp_order_id);
CREATE INDEX IF NOT EXISTS idx_ucp_checkout_sessions_status ON ucp_checkout_sessions(status);

-- Subscriptions table for recurring product subscriptions
CREATE TABLE IF NOT EXISTS subscriptions (
    id SERIAL PRIMARY KEY,
    -- NOT unique alone: a multi-seller recurring cart creates ONE Stripe
    -- subscription but persists one row per recurring item. Uniqueness is
    -- the composite index idx_subscriptions_sub_product_uq below.
    stripe_subscription_id TEXT NOT NULL,
    stripe_customer_id TEXT NOT NULL,
    buyer_pubkey TEXT,
    buyer_email TEXT NOT NULL,
    seller_pubkey TEXT NOT NULL,
    product_event_id TEXT NOT NULL,
    product_title TEXT,
    connected_account_id TEXT,
    quantity INTEGER NOT NULL DEFAULT 1,
    variant_info JSONB,
    frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'every_2_weeks', 'monthly', 'every_2_months', 'quarterly')),
    discount_percent DECIMAL(5,2) NOT NULL CHECK (discount_percent >= 0 AND discount_percent <= 100),
    base_price NUMERIC(12,2) NOT NULL,
    subscription_price NUMERIC(12,2) NOT NULL,
    currency TEXT NOT NULL DEFAULT 'usd',
    shipping_address JSONB,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused')),
    next_billing_date TIMESTAMP,
    next_shipping_date TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_stripe_subscription_id ON subscriptions(stripe_subscription_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_sub_product_uq ON subscriptions(stripe_subscription_id, product_event_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_stripe_customer_id ON subscriptions(stripe_customer_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_buyer_pubkey ON subscriptions(buyer_pubkey);
CREATE INDEX IF NOT EXISTS idx_subscriptions_buyer_email ON subscriptions(buyer_email);
CREATE INDEX IF NOT EXISTS idx_subscriptions_seller_pubkey ON subscriptions(seller_pubkey);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status);

-- Subscription notifications table
CREATE TABLE IF NOT EXISTS subscription_notifications (
    id SERIAL PRIMARY KEY,
    subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('renewal_reminder', 'address_change', 'cancellation')),
    sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    method TEXT NOT NULL CHECK (method IN ('email', 'nostr', 'both'))
);

CREATE INDEX IF NOT EXISTS idx_subscription_notifications_subscription_id ON subscription_notifications(subscription_id);
CREATE INDEX IF NOT EXISTS idx_subscription_notifications_type ON subscription_notifications(type);

-- Email flow definitions
CREATE TABLE IF NOT EXISTS email_flows (
    id SERIAL PRIMARY KEY,
    seller_pubkey TEXT NOT NULL,
    name TEXT NOT NULL,
    flow_type TEXT NOT NULL CHECK (flow_type IN ('welcome_series', 'abandoned_cart', 'post_purchase', 'winback', 'one_time')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_flows_seller_pubkey ON email_flows(seller_pubkey);
CREATE INDEX IF NOT EXISTS idx_email_flows_flow_type ON email_flows(flow_type);
CREATE INDEX IF NOT EXISTS idx_email_flows_status ON email_flows(status);

-- Individual steps in an email flow
CREATE TABLE IF NOT EXISTS email_flow_steps (
    id SERIAL PRIMARY KEY,
    flow_id INTEGER NOT NULL REFERENCES email_flows(id) ON DELETE CASCADE,
    step_order INTEGER NOT NULL,
    subject TEXT NOT NULL,
    body_html TEXT NOT NULL,
    delay_hours INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_flow_steps_flow_id ON email_flow_steps(flow_id);

-- Tracks who is enrolled in an email flow
CREATE TABLE IF NOT EXISTS email_flow_enrollments (
    id SERIAL PRIMARY KEY,
    flow_id INTEGER NOT NULL REFERENCES email_flows(id) ON DELETE CASCADE,
    recipient_email TEXT NOT NULL,
    recipient_pubkey TEXT,
    enrollment_data JSONB,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
    enrolled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_flow_enrollments_flow_id ON email_flow_enrollments(flow_id);
CREATE INDEX IF NOT EXISTS idx_email_flow_enrollments_recipient_email ON email_flow_enrollments(recipient_email);
CREATE INDEX IF NOT EXISTS idx_email_flow_enrollments_status ON email_flow_enrollments(status);

-- Tracks which steps have been sent for each enrollment
CREATE TABLE IF NOT EXISTS email_flow_executions (
    id SERIAL PRIMARY KEY,
    enrollment_id INTEGER NOT NULL REFERENCES email_flow_enrollments(id) ON DELETE CASCADE,
    step_id INTEGER NOT NULL REFERENCES email_flow_steps(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
    scheduled_for TIMESTAMP NOT NULL,
    sent_at TIMESTAMP,
    error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_email_flow_executions_enrollment_id ON email_flow_executions(enrollment_id);
CREATE INDEX IF NOT EXISTS idx_email_flow_executions_step_id ON email_flow_executions(step_id);
CREATE INDEX IF NOT EXISTS idx_email_flow_executions_status ON email_flow_executions(status);
CREATE INDEX IF NOT EXISTS idx_email_flow_executions_scheduled_for ON email_flow_executions(scheduled_for);

-- Tracks clicks on tracked links inside flow emails
CREATE TABLE IF NOT EXISTS email_flow_clicks (
    id SERIAL PRIMARY KEY,
    flow_id INTEGER NOT NULL REFERENCES email_flows(id) ON DELETE CASCADE,
    step_id INTEGER REFERENCES email_flow_steps(id) ON DELETE SET NULL,
    enrollment_id INTEGER REFERENCES email_flow_enrollments(id) ON DELETE SET NULL,
    execution_id INTEGER REFERENCES email_flow_executions(id) ON DELETE SET NULL,
    seller_pubkey TEXT NOT NULL,
    destination_url TEXT NOT NULL,
    clicked_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_flow_clicks_seller ON email_flow_clicks(seller_pubkey, clicked_at);
CREATE INDEX IF NOT EXISTS idx_email_flow_clicks_flow_step ON email_flow_clicks(flow_id, step_id);
CREATE INDEX IF NOT EXISTS idx_email_flow_clicks_enrollment ON email_flow_clicks(enrollment_id);

-- Tracks opens (tracking-pixel hits) on flow emails
CREATE TABLE IF NOT EXISTS email_flow_opens (
    id SERIAL PRIMARY KEY,
    flow_id INTEGER NOT NULL REFERENCES email_flows(id) ON DELETE CASCADE,
    step_id INTEGER REFERENCES email_flow_steps(id) ON DELETE SET NULL,
    enrollment_id INTEGER REFERENCES email_flow_enrollments(id) ON DELETE SET NULL,
    execution_id INTEGER REFERENCES email_flow_executions(id) ON DELETE SET NULL,
    seller_pubkey TEXT NOT NULL,
    opened_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_flow_opens_seller ON email_flow_opens(seller_pubkey, opened_at);
CREATE INDEX IF NOT EXISTS idx_email_flow_opens_flow_step ON email_flow_opens(flow_id, step_id);
CREATE INDEX IF NOT EXISTS idx_email_flow_opens_execution ON email_flow_opens(execution_id);

-- Attributes orders back to the flow email that drove them (last-touch)
CREATE TABLE IF NOT EXISTS email_flow_conversions (
    id SERIAL PRIMARY KEY,
    seller_pubkey TEXT NOT NULL,
    flow_id INTEGER NOT NULL REFERENCES email_flows(id) ON DELETE CASCADE,
    step_id INTEGER REFERENCES email_flow_steps(id) ON DELETE SET NULL,
    enrollment_id INTEGER REFERENCES email_flow_enrollments(id) ON DELETE SET NULL,
    execution_id INTEGER REFERENCES email_flow_executions(id) ON DELETE SET NULL,
    order_id TEXT NOT NULL,
    amount TEXT,
    currency TEXT,
    attributed_event TEXT NOT NULL CHECK (attributed_event IN ('click', 'sent')),
    converted_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE(order_id, seller_pubkey)
);

CREATE INDEX IF NOT EXISTS idx_email_flow_conversions_seller ON email_flow_conversions(seller_pubkey, converted_at);
CREATE INDEX IF NOT EXISTS idx_email_flow_conversions_flow_step ON email_flow_conversions(flow_id, step_id);

-- Cart activity reports for abandoned cart flow triggers
CREATE TABLE IF NOT EXISTS cart_reports (
    id SERIAL PRIMARY KEY,
    seller_pubkey TEXT NOT NULL,
    buyer_email TEXT NOT NULL,
    buyer_pubkey TEXT,
    cart_items JSONB NOT NULL,
    reported_at TIMESTAMP NOT NULL DEFAULT NOW(),
    enrolled BOOLEAN DEFAULT FALSE,
    UNIQUE(seller_pubkey, buyer_email)
);

CREATE INDEX IF NOT EXISTS idx_cart_reports_reported_at ON cart_reports(reported_at);
CREATE INDEX IF NOT EXISTS idx_cart_reports_enrolled ON cart_reports(enrolled);

-- Shop slug registry for storefront URLs
CREATE TABLE IF NOT EXISTS shop_slugs (
    id SERIAL PRIMARY KEY,
    pubkey TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_shop_slugs_slug ON shop_slugs(slug);
CREATE INDEX IF NOT EXISTS idx_shop_slugs_pubkey ON shop_slugs(pubkey);

-- Custom domain mappings for seller storefronts
CREATE TABLE IF NOT EXISTS custom_domains (
    id SERIAL PRIMARY KEY,
    pubkey TEXT NOT NULL UNIQUE,
    domain TEXT NOT NULL UNIQUE,
    shop_slug TEXT NOT NULL,
    verified BOOLEAN DEFAULT FALSE,
    domain_type TEXT DEFAULT 'subdomain',
    verification_token TEXT,
    tls_status TEXT DEFAULT 'pending_dns',
    attached_at TIMESTAMP,
    admin_notified_at TIMESTAMP,
    provider_status TEXT,
    provider_error TEXT,
    provider_records JSONB,
    www_redirect BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS provider_status TEXT;
ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS provider_error TEXT;
ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS provider_records JSONB;
ALTER TABLE custom_domains ADD COLUMN IF NOT EXISTS www_redirect BOOLEAN DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_custom_domains_domain ON custom_domains(domain);
CREATE INDEX IF NOT EXISTS idx_custom_domains_pubkey ON custom_domains(pubkey);
CREATE INDEX IF NOT EXISTS idx_custom_domains_tls_status ON custom_domains(tls_status);

-- Seller-owned authenticated email sending domains (SendGrid Domain Authentication).
-- Lets Herd sellers send order + flow emails from their own domain. The custom
-- from-address is only used once SendGrid reports the domain valid; otherwise
-- the platform's global verified sender is used.
CREATE TABLE IF NOT EXISTS email_sender_domains (
    id SERIAL PRIMARY KEY,
    pubkey TEXT NOT NULL UNIQUE,
    domain TEXT NOT NULL UNIQUE,
    sendgrid_domain_id BIGINT UNIQUE,
    subdomain TEXT,
    dns_records JSONB,
    valid BOOLEAN DEFAULT FALSE,
    from_email TEXT,
    last_validation_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_sender_domains_pubkey ON email_sender_domains(pubkey);
CREATE INDEX IF NOT EXISTS idx_email_sender_domains_domain ON email_sender_domains(domain);

-- Email popup captures for storefront discount popups
CREATE TABLE IF NOT EXISTS popup_email_captures (
    id SERIAL PRIMARY KEY,
    seller_pubkey TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    discount_code TEXT NOT NULL,
    discount_percentage DECIMAL(5,2) NOT NULL,
    source TEXT NOT NULL DEFAULT 'popup',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(seller_pubkey, email)
);

CREATE INDEX IF NOT EXISTS idx_popup_email_captures_seller ON popup_email_captures(seller_pubkey);
CREATE INDEX IF NOT EXISTS idx_popup_email_captures_email ON popup_email_captures(email);

-- Origin of each captured contact: 'popup' (welcome-offer popup, gets a discount
-- code) vs 'subscription' (storefront subscription form, no code). Added after the
-- table shipped, so backfill existing rows once: rows with an empty discount_code
-- were subscription signups, everything else came from the popup. The guard on
-- column existence keeps the backfill a one-time operation on re-applies.
DO $popup_source_migrate$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'popup_email_captures' AND column_name = 'source'
  ) THEN
    ALTER TABLE popup_email_captures ADD COLUMN source TEXT NOT NULL DEFAULT 'popup';
    UPDATE popup_email_captures
       SET source = 'subscription'
     WHERE COALESCE(discount_code, '') = '';
  END IF;
END
$popup_source_migrate$;

-- Account recovery: universal table for all auth types (email, oauth, nsec)
CREATE TABLE IF NOT EXISTS account_recovery (
    id SERIAL PRIMARY KEY,
    pubkey VARCHAR(64) NOT NULL,
    email VARCHAR(255) NOT NULL,
    recovery_key_hash VARCHAR(255) NOT NULL,
    recovery_encrypted_nsec TEXT NOT NULL,
    auth_type VARCHAR(20) NOT NULL CHECK (auth_type IN ('email', 'oauth', 'nsec')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(pubkey)
);

CREATE INDEX IF NOT EXISTS idx_account_recovery_email ON account_recovery(email);
CREATE INDEX IF NOT EXISTS idx_account_recovery_pubkey ON account_recovery(pubkey);

-- Recovery tokens for email-based verification
CREATE TABLE IF NOT EXISTS account_recovery_tokens (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    token VARCHAR(255) NOT NULL UNIQUE,
    expires_at TIMESTAMP NOT NULL,
    used BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_recovery_tokens_token ON account_recovery_tokens(token);
CREATE INDEX IF NOT EXISTS idx_recovery_tokens_email ON account_recovery_tokens(email);

-- Centralized inventory tracking
CREATE TABLE IF NOT EXISTS inventory (
    id SERIAL PRIMARY KEY,
    product_id TEXT NOT NULL,
    seller_pubkey TEXT NOT NULL,
    variant_key TEXT NOT NULL DEFAULT '_default',
    quantity INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'system' CHECK (source IN ('system', 'seller_override', 'nostr_sync')),
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(product_id, variant_key)
);

CREATE INDEX IF NOT EXISTS idx_inventory_product_id ON inventory(product_id);
CREATE INDEX IF NOT EXISTS idx_inventory_seller_pubkey ON inventory(seller_pubkey);

-- Inventory change log for auditing
CREATE TABLE IF NOT EXISTS inventory_log (
    id SERIAL PRIMARY KEY,
    product_id TEXT NOT NULL,
    variant_key TEXT NOT NULL DEFAULT '_default',
    change_amount INTEGER NOT NULL,
    reason TEXT NOT NULL,
    order_id TEXT,
    previous_quantity INTEGER NOT NULL,
    new_quantity INTEGER NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_inventory_log_product_id ON inventory_log(product_id);
CREATE INDEX IF NOT EXISTS idx_inventory_log_order_id ON inventory_log(order_id);

-- ============================================================================
-- Affiliate program: seller-managed referral codes/links with configurable
-- buyer discounts, affiliate rebates, payout schedules, and connected payout
-- destinations (lightning address or Stripe Connect account). When no payout
-- destination is set, balances accrue for out-of-band manual settlement.
-- ============================================================================

-- Affiliate identity. Created by the seller, optionally claimed by the
-- affiliate via a unique invite token to set their own payout method.
CREATE TABLE IF NOT EXISTS affiliates (
    id SERIAL PRIMARY KEY,
    seller_pubkey TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT,
    -- Affiliate's own platform pubkey (only set when they claim the invite
    -- and sign in). Used to gate the self-service page after claim.
    affiliate_pubkey TEXT,
    -- Single-use-ish opaque token used in the affiliate self-service URL.
    invite_token TEXT NOT NULL UNIQUE,
    invite_claimed_at TIMESTAMP,
    -- Payout destinations (either, both, or neither may be set).
    lightning_address TEXT,
    stripe_account_id TEXT,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Defaults for the failure-tracking columns added below in the migration
-- block. Listed inline as well so freshly-created databases get them on the
-- first CREATE TABLE pass.
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS payouts_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS payout_failure_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS last_payout_failure_at TIMESTAMP;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS last_payout_failure_reason TEXT;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS email_notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS stripe_charges_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS stripe_payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE affiliates ADD COLUMN IF NOT EXISTS stripe_onboarding_complete BOOLEAN NOT NULL DEFAULT FALSE;

-- Lightweight click-through tracking for affiliate links. One row per page
-- impression where ?ref=CODE was present. Keeps just enough metadata to
-- compute conversion rate; intentionally no IP, no user-agent fingerprint.
CREATE TABLE IF NOT EXISTS affiliate_clicks (
    id BIGSERIAL PRIMARY KEY,
    seller_pubkey TEXT NOT NULL,
    code TEXT NOT NULL,
    landing_path TEXT,
    referer_host TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_affiliate_clicks_seller_code
  ON affiliate_clicks(seller_pubkey, code);
CREATE INDEX IF NOT EXISTS idx_affiliate_clicks_created_at
  ON affiliate_clicks(created_at);

CREATE INDEX IF NOT EXISTS idx_affiliates_seller_pubkey ON affiliates(seller_pubkey);
CREATE INDEX IF NOT EXISTS idx_affiliates_invite_token ON affiliates(invite_token);
CREATE INDEX IF NOT EXISTS idx_affiliates_affiliate_pubkey ON affiliates(affiliate_pubkey);

-- Referral codes/links bound to an affiliate. A single affiliate can own
-- many codes (e.g. for different campaigns).
CREATE TABLE IF NOT EXISTS affiliate_codes (
    id SERIAL PRIMARY KEY,
    affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
    seller_pubkey TEXT NOT NULL,
    code TEXT NOT NULL,
    -- Affiliate rebate (commission) applied to the seller's net subtotal.
    rebate_type TEXT NOT NULL CHECK (rebate_type IN ('percent', 'fixed')),
    rebate_value NUMERIC(12,2) NOT NULL CHECK (rebate_value >= 0),
    -- Buyer discount applied at checkout.
    buyer_discount_type TEXT NOT NULL DEFAULT 'percent' CHECK (buyer_discount_type IN ('percent', 'fixed')),
    buyer_discount_value NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (buyer_discount_value >= 0),
    -- Currency hint for fixed-amount values (uses seller's primary currency
    -- when null; sats are also supported for bitcoin orders).
    currency TEXT,
    -- Payout cadence for accrued affiliate rebates. Real-time payouts were
    -- removed to make refund clawbacks deterministic — everything accrues and
    -- is settled in batch by the cron at the configured cadence.
    payout_schedule TEXT NOT NULL DEFAULT 'monthly' CHECK (payout_schedule IN ('weekly', 'biweekly', 'monthly')),
    expiration BIGINT,
    max_uses INTEGER,
    times_used INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(seller_pubkey, code)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_codes_seller_pubkey ON affiliate_codes(seller_pubkey);
CREATE INDEX IF NOT EXISTS idx_affiliate_codes_affiliate_id ON affiliate_codes(affiliate_id);
CREATE INDEX IF NOT EXISTS idx_affiliate_codes_code ON affiliate_codes(code);

-- One row per attributed sale. The rebate is captured at order time and
-- moves through the lifecycle pending -> payable -> paid (or skipped on
-- refund/cancel).
CREATE TABLE IF NOT EXISTS affiliate_referrals (
    id SERIAL PRIMARY KEY,
    affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
    code_id INTEGER NOT NULL REFERENCES affiliate_codes(id) ON DELETE CASCADE,
    seller_pubkey TEXT NOT NULL,
    order_id TEXT NOT NULL,
    payment_rail TEXT NOT NULL CHECK (payment_rail IN ('stripe', 'bitcoin')),
    -- Order subtotal in smallest units of `currency` (cents for fiat, sats
    -- for sats). The rebate amount is precomputed using the code config.
    gross_subtotal_smallest NUMERIC(20,0) NOT NULL,
    buyer_discount_smallest NUMERIC(20,0) NOT NULL DEFAULT 0,
    rebate_smallest NUMERIC(20,0) NOT NULL DEFAULT 0,
    currency TEXT NOT NULL,
    -- Payout state machine.
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'payable', 'paid', 'cancelled', 'refunded')),
    -- Set when this referral has been paid out by the scheduled cron job.
    payout_id INTEGER,
    -- Reserved column kept for back-compat. Real-time payouts were removed.
    realtime_transfer_ref TEXT,
    -- Refund/clawback bookkeeping. When the order is refunded after the
    -- referral has already been paid out, we mark the original 'paid'
    -- referral as 'refunded' and record the refunded amount + Stripe ref.
    refunded_smallest NUMERIC(20,0) NOT NULL DEFAULT 0,
    refund_event_ref TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(order_id, code_id)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_affiliate_id ON affiliate_referrals(affiliate_id);
CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_seller_pubkey ON affiliate_referrals(seller_pubkey);
CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_status ON affiliate_referrals(status);
CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_order_id ON affiliate_referrals(order_id);

-- Aggregated payout records. A payout groups one or more referrals into
-- a single settlement (real-time, scheduled, or marked-as-paid manually).
CREATE TABLE IF NOT EXISTS affiliate_payouts (
    id SERIAL PRIMARY KEY,
    affiliate_id INTEGER NOT NULL REFERENCES affiliates(id) ON DELETE CASCADE,
    seller_pubkey TEXT NOT NULL,
    method TEXT NOT NULL CHECK (method IN ('stripe', 'lightning', 'manual')),
    amount_smallest NUMERIC(20,0) NOT NULL,
    currency TEXT NOT NULL,
    -- External reference: stripe transfer id, LN payment hash, or free-form
    -- note for manual payouts.
    external_ref TEXT,
    note TEXT,
    status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'failed')),
    paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_affiliate_payouts_affiliate_id ON affiliate_payouts(affiliate_id);
CREATE INDEX IF NOT EXISTS idx_affiliate_payouts_seller_pubkey ON affiliate_payouts(seller_pubkey);

-- ============================================================================
-- Affiliate program migration: tighten payout schedule to weekly/biweekly/
-- monthly (real-time rebates removed), add 'refunded' status + clawback
-- columns. Idempotent so existing databases can be re-applied safely.
-- ============================================================================
DO $aff_migrate$
BEGIN
  -- Map deprecated schedules onto the new defaults.
  EXECUTE 'UPDATE affiliate_codes SET payout_schedule = ''monthly'' WHERE payout_schedule IN (''every_sale'', ''daily'')';
  -- Replace the old CHECK constraint.
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_codes_payout_schedule_check'
  ) THEN
    ALTER TABLE affiliate_codes DROP CONSTRAINT affiliate_codes_payout_schedule_check;
  END IF;
  ALTER TABLE affiliate_codes
    ADD CONSTRAINT affiliate_codes_payout_schedule_check
    CHECK (payout_schedule IN ('weekly', 'biweekly', 'monthly'));
  ALTER TABLE affiliate_codes ALTER COLUMN payout_schedule SET DEFAULT 'monthly';

  -- Refund/clawback columns on referrals.
  ALTER TABLE affiliate_referrals
    ADD COLUMN IF NOT EXISTS refunded_smallest NUMERIC(20,0) NOT NULL DEFAULT 0;
  ALTER TABLE affiliate_referrals
    ADD COLUMN IF NOT EXISTS refund_event_ref TEXT;
  -- Allow 'refunded' status.
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_referrals_status_check'
  ) THEN
    ALTER TABLE affiliate_referrals DROP CONSTRAINT affiliate_referrals_status_check;
  END IF;
  ALTER TABLE affiliate_referrals
    ADD CONSTRAINT affiliate_referrals_status_check
    CHECK (status IN ('pending', 'payable', 'paid', 'cancelled', 'refunded'));

  -- Payout enable/disable flag + failure tracking on affiliates.
  ALTER TABLE affiliates
    ADD COLUMN IF NOT EXISTS payouts_enabled BOOLEAN NOT NULL DEFAULT TRUE;
  ALTER TABLE affiliates
    ADD COLUMN IF NOT EXISTS payout_failure_count INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE affiliates
    ADD COLUMN IF NOT EXISTS last_payout_failure_at TIMESTAMP;
  ALTER TABLE affiliates
    ADD COLUMN IF NOT EXISTS last_payout_failure_reason TEXT;

  -- Case-insensitive uniqueness for affiliate codes scoped per seller. The
  -- existing UNIQUE(seller_pubkey, code) is case-sensitive; this functional
  -- index closes the gap so 'SAVE10' and 'save10' can't both exist.
  CREATE UNIQUE INDEX IF NOT EXISTS uniq_affiliate_codes_seller_upper_code
    ON affiliate_codes (seller_pubkey, UPPER(code));
END
$aff_migrate$;

-- ===========================================================================
-- Pro membership tier (paid seller tier). Status is resolved in code from the
-- forward-looking lapse timeline stored here (trial/period end → grace →
-- read-only → hidden).
-- ===========================================================================
CREATE TABLE IF NOT EXISTS pro_memberships (
    id SERIAL PRIMARY KEY,
    pubkey TEXT NOT NULL UNIQUE,
    -- 'apple' = App Store in-app purchase via RevenueCat (iOS app).
    billing_method TEXT CHECK (billing_method IN ('stripe', 'manual', 'apple')),
    term TEXT CHECK (term IN ('monthly', 'yearly')),
    -- Wrangler lifetime grant: never expires, lapse timeline ignored.
    lifetime BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'free',
    stripe_customer_id TEXT,
    stripe_subscription_id TEXT,
    trial_end TIMESTAMP,
    current_period_end TIMESTAMP,
    grace_until TIMESTAMP,
    readonly_until TIMESTAMP,
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    trial_reminder_sent_at TIMESTAMP,
    due_reminder_sent_at TIMESTAMP,
    readonly_notice_sent_at TIMESTAMP,
    hidden_notice_sent_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_pro_memberships_pubkey ON pro_memberships(pubkey);
CREATE INDEX IF NOT EXISTS idx_pro_memberships_stripe_subscription_id ON pro_memberships(stripe_subscription_id);
CREATE INDEX IF NOT EXISTS idx_pro_memberships_stripe_customer_id ON pro_memberships(stripe_customer_id);

CREATE TABLE IF NOT EXISTS pro_manual_invoices (
    id SERIAL PRIMARY KEY,
    invoice_id TEXT NOT NULL UNIQUE,
    pubkey TEXT NOT NULL,
    -- NULL term marks a one-time Wrangler lifetime invoice (see `lifetime`).
    term TEXT CHECK (term IN ('monthly', 'yearly')),
    -- When true this invoice buys lifetime access rather than one term.
    lifetime BOOLEAN NOT NULL DEFAULT FALSE,
    method TEXT NOT NULL CHECK (method IN ('bitcoin', 'fiat')),
    amount_usd_cents INTEGER NOT NULL,
    amount_sats INTEGER,
    bolt11 TEXT,
    verify_url TEXT,
    payment_hash TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'canceled')),
    due_at TIMESTAMP NOT NULL,
    paid_at TIMESTAMP,
    -- Set only once the membership extension for this invoice has been applied.
    -- Guards the paid→entitled step so a partial failure can be safely retried.
    membership_applied_at TIMESTAMP,
    -- Exact entitlement window this charge paid for, persisted at settle time so
    -- the billing history doesn't have to replay the stacking heuristic.
    coverage_start TIMESTAMP,
    coverage_end TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_pro_manual_invoices_pubkey ON pro_manual_invoices(pubkey);
CREATE INDEX IF NOT EXISTS idx_pro_manual_invoices_status ON pro_manual_invoices(status);
CREATE INDEX IF NOT EXISTS idx_pro_manual_invoices_invoice_id ON pro_manual_invoices(invoice_id);

CREATE TABLE IF NOT EXISTS pro_settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Authed sellers table: pubkeys that have entered the listing password.
-- The marketplace only displays products from pubkeys recorded here.
CREATE TABLE IF NOT EXISTS authed_sellers (
    pubkey TEXT PRIMARY KEY,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Shared (cross-instance) rate-limit counters. One row per (bucket, key) — e.g.
-- ("agent-view", client IP). Backs utils/rate-limit.ts so the configured ceiling
-- is enforced consistently across horizontally-scaled instances instead of
-- per-process. Expired rows are pruned opportunistically.
CREATE TABLE IF NOT EXISTS rate_limit_counters (
    bucket TEXT NOT NULL,
    rate_key TEXT NOT NULL,
    window_start BIGINT NOT NULL,
    reset_at BIGINT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (bucket, rate_key)
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_counters_reset_at ON rate_limit_counters(reset_at);

-- Cashu escrow: verified buyer commitments + durable release/refund outbox.
-- Keep in sync with the runtime bootstrap in utils/db/db-service.ts
-- (initializeTables), which is authoritative for hosted environments.
CREATE TABLE IF NOT EXISTS cashu_escrow_registrations (
    escrow_id TEXT PRIMARY KEY,
    buyer_pubkey TEXT NOT NULL,
    seller_pubkey TEXT NOT NULL,
    order_id TEXT NOT NULL,
    amount_sats BIGINT NOT NULL CHECK (amount_sats > 0),
    mint_url TEXT NOT NULL,
    arbiter_pubkey TEXT,
    expires_at TIMESTAMP NOT NULL,
    commitment_event JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'locked'
        CHECK (status IN ('locked', 'released', 'refunded')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_cashu_escrow_registrations_seller
    ON cashu_escrow_registrations(seller_pubkey);
CREATE INDEX IF NOT EXISTS idx_cashu_escrow_registrations_buyer
    ON cashu_escrow_registrations(buyer_pubkey);
CREATE INDEX IF NOT EXISTS idx_cashu_escrow_registrations_expiry
    ON cashu_escrow_registrations(status, expires_at);

-- One payout action per escrow: outbox_id IS the escrow id, and the UNIQUE
-- keeps that true even for writers bypassing the service layer.
CREATE TABLE IF NOT EXISTS cashu_escrow_outbox (
    outbox_id TEXT PRIMARY KEY,
    escrow_id TEXT NOT NULL UNIQUE
        REFERENCES cashu_escrow_registrations(escrow_id),
    action TEXT NOT NULL CHECK (action IN ('release', 'refund')),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'processing', 'done')),
    attempts INTEGER NOT NULL DEFAULT 0,
    claim_token TEXT,
    claimed_at TIMESTAMP,
    last_error TEXT,
    -- Signed P2PK payout proofs the worker swaps at the mint, and the
    -- payee-locked output proofs recorded when the payout finalizes.
    payout_payload JSONB,
    payout_outputs JSONB,
    -- Payee-locked swap outputs persisted after prepare and BEFORE the mint
    -- call, so a crash mid-swap is recoverable via the mint's NUT-09
    -- /restore endpoint instead of burning the payout.
    prepared_outputs JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_cashu_escrow_outbox_pending
    ON cashu_escrow_outbox(status, created_at);

-- Mobile seller activity and push delivery

CREATE TABLE IF NOT EXISTS mobile_notification_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_pubkey TEXT NOT NULL CHECK (seller_pubkey ~ '^[0-9a-f]{64}$'),
  installation_id UUID NOT NULL,
  deployment TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('ios','android')),
  token_ciphertext TEXT NOT NULL,
  token_digest TEXT NOT NULL,
  nonce_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '5 minutes',
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mobile_challenges_expiry ON mobile_notification_challenges(expires_at);

CREATE TABLE IF NOT EXISTS mobile_push_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_pubkey TEXT NOT NULL CHECK (seller_pubkey ~ '^[0-9a-f]{64}$'),
  installation_id UUID NOT NULL,
  deployment TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('ios','android')),
  token_ciphertext TEXT NOT NULL,
  token_digest TEXT NOT NULL,
  revocation_hash TEXT NOT NULL,
  generation INTEGER NOT NULL DEFAULT 1 CHECK (generation > 0),
  enabled BOOLEAN NOT NULL DEFAULT true,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sent_at TIMESTAMPTZ,
  UNIQUE (installation_id, deployment)
);
ALTER TABLE mobile_push_devices ADD COLUMN IF NOT EXISTS send_attempts_at TIMESTAMPTZ[] NOT NULL DEFAULT '{}';
ALTER TABLE mobile_push_devices ADD COLUMN IF NOT EXISTS covered_activity_at TIMESTAMPTZ;
ALTER TABLE mobile_push_devices ADD COLUMN IF NOT EXISTS covered_activity_id UUID;
CREATE UNIQUE INDEX IF NOT EXISTS idx_mobile_active_token ON mobile_push_devices(deployment, token_digest) WHERE enabled;
CREATE INDEX IF NOT EXISTS idx_mobile_devices_seller ON mobile_push_devices(seller_pubkey, deployment);

CREATE TABLE IF NOT EXISTS mobile_notification_activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id TEXT NOT NULL,
  recipient_pubkey TEXT NOT NULL CHECK (recipient_pubkey ~ '^[0-9a-f]{64}$'),
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (message_id, recipient_pubkey)
);
CREATE INDEX IF NOT EXISTS idx_mobile_activity_recipient ON mobile_notification_activity(recipient_pubkey, ingested_at);

CREATE TABLE IF NOT EXISTS mobile_push_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id UUID NOT NULL REFERENCES mobile_notification_activity(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES mobile_push_devices(id) ON DELETE CASCADE,
  binding_generation INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','accepted','provider_accepted','retry_wait','invalid_device','failed','expired','superseded')),
  attempts INTEGER NOT NULL DEFAULT 0,
  due_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_token UUID,
  lease_expires_at TIMESTAMPTZ,
  ticket_id TEXT,
  receipt_due_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ,
  UNIQUE (activity_id, device_id, binding_generation)
);
CREATE INDEX IF NOT EXISTS idx_mobile_deliveries_due ON mobile_push_deliveries(status, due_at);
CREATE INDEX IF NOT EXISTS idx_mobile_receipts_due ON mobile_push_deliveries(receipt_due_at) WHERE status='accepted';

CREATE OR REPLACE FUNCTION capture_mobile_message_activity() RETURNS trigger AS $$
DECLARE recipients TEXT[];
BEGIN
  IF NEW.kind <> 1059 OR jsonb_typeof(NEW.tags) IS DISTINCT FROM 'array' THEN
    RETURN NEW;
  END IF;
  SELECT array_agg(DISTINCT tag->>1) INTO recipients
  FROM jsonb_array_elements(NEW.tags) tag
  WHERE tag->>0='p' AND tag->>1 ~ '^[0-9a-f]{64}$';
  IF cardinality(recipients)=1 THEN
    INSERT INTO mobile_notification_activity(message_id,recipient_pubkey)
    VALUES (NEW.id,recipients[1]) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='capture_mobile_message_activity_insert' AND tgrelid='message_events'::regclass) THEN
    CREATE TRIGGER capture_mobile_message_activity_insert
    AFTER INSERT ON message_events FOR EACH ROW EXECUTE FUNCTION capture_mobile_message_activity();
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS regulation_agency_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state TEXT NOT NULL CHECK (state ~ '^[A-Z]{2}$'),
  category TEXT CHECK (category IS NULL OR category ~ '^[a-z][a-z0-9_]*$'),
  agency_name TEXT NOT NULL CHECK (length(btrim(agency_name)) > 0),
  contact_url TEXT NOT NULL CHECK (contact_url ~ '^https?://'),
  phone TEXT,
  email TEXT,
  last_verified_at DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_regulation_agency_contacts_state ON regulation_agency_contacts(state, category);

CREATE TABLE IF NOT EXISTS regulation_corpus_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state TEXT NOT NULL CHECK (state ~ '^[A-Z]{2}$'),
  category TEXT NOT NULL CHECK (category ~ '^[a-z][a-z0-9_]*$'),
  channel TEXT NOT NULL CHECK (channel ~ '^[a-z][a-z0-9_]*$'),
  decision TEXT NOT NULL CHECK (decision IN ('allowed','conditional','prohibited')),
  conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary TEXT NOT NULL CHECK (length(btrim(summary)) > 0),
  citation_url TEXT NOT NULL CHECK (citation_url ~ '^https?://'),
  citation_title TEXT NOT NULL CHECK (length(btrim(citation_title)) > 0),
  statute_excerpt TEXT NOT NULL CHECK (length(btrim(statute_excerpt)) > 0),
  effective_date DATE,
  last_verified_at DATE NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('statute_verified','agency_guidance')),
  search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', summary || ' ' || statute_excerpt)) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_regulation_corpus_rules_slot ON regulation_corpus_rules(state, category, channel);
CREATE INDEX IF NOT EXISTS idx_regulation_corpus_rules_tsv ON regulation_corpus_rules USING gin(search_tsv);

-- Durable public-content decisions (runtime source: initializeTables in utils/db/db-service.ts)
CREATE TABLE IF NOT EXISTS content_moderation_decisions (
    key TEXT PRIMARY KEY,
    policy_version TEXT NOT NULL,
    allowed BOOLEAN NOT NULL,
    recheck_at TIMESTAMPTZ NOT NULL,
    decided_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Farm map tables (runtime source: ensureFarmMapSchema in utils/db/farm-map-schema.ts)
CREATE TABLE IF NOT EXISTS map_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('farm','ranch','dairy','food_business','market','retailer','other')),
  description TEXT,
  products TEXT[] NOT NULL DEFAULT '{}',
  services TEXT[] NOT NULL DEFAULT '{}',
  raw_milk BOOLEAN NOT NULL DEFAULT false,
  regenerative BOOLEAN NOT NULL DEFAULT false,
  rawmi_listed BOOLEAN NOT NULL DEFAULT false,
  phone TEXT,
  email TEXT,
  website TEXT,
  address TEXT,
  city TEXT,
  region TEXT,
  postal_code TEXT,
  country TEXT NOT NULL DEFAULT 'US',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  public_lat DOUBLE PRECISION,
  public_lng DOUBLE PRECISION,
  location_precision TEXT NOT NULL DEFAULT 'exact' CHECK (location_precision IN ('exact','area','town')),
  geohash TEXT,
  image_url TEXT,
  origin TEXT NOT NULL CHECK (origin IN ('import','seller','request')),
  owner_pubkey TEXT,
  stall_slug TEXT,
  claim_status TEXT NOT NULL DEFAULT 'unclaimed' CHECK (claim_status IN ('unclaimed','pending','claimed','disputed')),
  visibility TEXT NOT NULL DEFAULT 'visible' CHECK (visibility IN ('visible','hidden','removed')),
  merged_into UUID,
  show_on_map BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_map_listings_coords ON map_listings(public_lat, public_lng);
CREATE INDEX IF NOT EXISTS idx_map_listings_normalized_name ON map_listings(normalized_name);
CREATE INDEX IF NOT EXISTS idx_map_listings_owner ON map_listings(owner_pubkey);
CREATE INDEX IF NOT EXISTS idx_map_listings_claim_status ON map_listings(claim_status);
CREATE INDEX IF NOT EXISTS idx_map_listings_visibility ON map_listings(visibility);

CREATE TABLE IF NOT EXISTS map_listing_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES map_listings(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  location_type TEXT NOT NULL CHECK (location_type IN ('farmers_market','pickup','store','drop_point','other')),
  address TEXT,
  city TEXT,
  region TEXT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  schedule TEXT,
  source TEXT
);
CREATE INDEX IF NOT EXISTS idx_map_listing_locations_listing ON map_listing_locations(listing_id);

CREATE TABLE IF NOT EXISTS map_listing_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES map_listings(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  source_record_id TEXT NOT NULL,
  source_url TEXT,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE(source, source_record_id)
);

CREATE TABLE IF NOT EXISTS map_listing_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payload JSONB NOT NULL,
  contact_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  submitted_by_pubkey TEXT,
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS map_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES map_listings(id) ON DELETE CASCADE,
  claimant_pubkey TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('email_code','website_meta','dns_txt','stall_link','manual')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','approved','rejected','disputed','withdrawn')),
  token_hash TEXT,
  code_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  decision_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_map_claims_listing ON map_claims(listing_id, status);

CREATE TABLE IF NOT EXISTS map_claim_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id UUID,
  listing_id UUID NOT NULL,
  actor_pubkey TEXT,
  action TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS map_removal_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES map_listings(id) ON DELETE CASCADE,
  requester_email TEXT NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS geocode_cache (
  query_normalized TEXT PRIMARY KEY,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  precision TEXT NOT NULL,
  provider TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS map_import_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'staged' CHECK (status IN ('staged','approved','rejected')),
  record_count INTEGER NOT NULL DEFAULT 0,
  dry_run BOOLEAN NOT NULL DEFAULT true,
  report JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS map_relay_publications (
  listing_id UUID PRIMARY KEY REFERENCES map_listings(id) ON DELETE CASCADE,
  event_id TEXT,
  kind INTEGER NOT NULL DEFAULT 31300,
  published_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ
);
