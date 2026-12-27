/* eslint-disable */
/**
 * Stacks API client, generated from OpenAPI.
 * Do not edit; run buddy generate:openapi.
 * No imports or dependencies.
 */


export type ApiResult<T> =
  | { ok: true, status: number, data: T, headers: Headers }
  | { ok: false, status: number, error: unknown, headers: Headers }

export interface ClientConfig {
  baseUrl: string
  token?: string
  headers?: Record<string, string>
  fetch?: typeof fetch
}
export interface RequestOptions {
  signal?: AbortSignal
  headers?: Record<string, string>
  /** Select one of the operation's declared request media types. */
  contentType?: string
}
interface Parameter {
  name: string
  in: string
  required: boolean
  group?: string
  style?: string
  explode?: boolean
}
interface BodyDescription { required: boolean, content: string[] }

function parameterValue(input: Record<string, unknown>, parameter: Parameter): unknown {
  const fields = parameter.group ? input[parameter.group] : input
  if (parameter.in === 'header' && fields && typeof fields === 'object') {
    const entries = Object.entries(fields).filter(([key]) => key.toLowerCase() === parameter.name.toLowerCase())
    return entries.at(-1)?.[1]
  }
  return fields && typeof fields === 'object' && Object.hasOwn(fields, parameter.name)
    ? (fields as Record<string, unknown>)[parameter.name] : undefined
}
function scalar(value: unknown): string {
  if (typeof value === 'object' && value !== null) throw new TypeError('Nested parameter values require an explicit supported serialization')
  return String(value)
}
function queryParameter(url: URL, parameter: Parameter, value: unknown): void {
  const style = parameter.style ?? 'form'
  const explode = parameter.explode ?? style === 'form'
  if (style === 'deepObject') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('deepObject requires an object')
    for (const [key, item] of Object.entries(value)) url.searchParams.append(parameter.name + '[' + key + ']', scalar(item))
  }
  else if (Array.isArray(value)) {
    if (style === 'form' && explode) {
      for (const item of value) url.searchParams.append(parameter.name, scalar(item))
    }
    else url.searchParams.append(parameter.name, value.map(scalar).join(style === 'spaceDelimited' ? ' ' : style === 'pipeDelimited' ? '|' : ','))
  }
  else if (value && typeof value === 'object') {
    if (style !== 'form') throw new TypeError('Object queries require form or deepObject style')
    if (explode) for (const [key, item] of Object.entries(value)) url.searchParams.append(key, scalar(item))
    else url.searchParams.append(parameter.name, Object.entries(value).flatMap(([key, item]) => [key, scalar(item)]).join(','))
  }
  else url.searchParams.append(parameter.name, scalar(value))
}
function simpleParameter(value: unknown, explode: boolean, encode: (value: string) => string): string {
  if (Array.isArray(value)) return value.map(item => encode(scalar(item))).join(',')
  if (value && typeof value === 'object') return Object.entries(value).map(([key, item]) => encode(key) + (explode ? '=' : ',') + encode(scalar(item))).join(',')
  return encode(scalar(value))
}
function buildUrl(config: ClientConfig, route: string, input: Record<string, unknown>, parameters: Parameter[], headers: Headers): string {
  const path = new Map<string, string>()
  for (const parameter of parameters) {
    const value = parameterValue(input, parameter)
    if (value === undefined || value === null) {
      if (parameter.required) throw new TypeError('Missing required ' + parameter.in + ' parameter: ' + parameter.name)
      continue
    }
    if (parameter.in === 'path') {
      const segment = simpleParameter(value, parameter.explode ?? false, encodeURIComponent)
      if (segment === '.' || segment === '..') throw new TypeError('Dot-only path parameters are not allowed')
      path.set(parameter.name, segment)
    }
    else if (parameter.in === 'header') headers.set(parameter.name, simpleParameter(value, parameter.explode ?? false, value => value))
  }
  const filled = route.replace(/\{([^{}]+)\}/g, (_, key: string) => {
    const value = path.get(key)
    if (value === undefined) throw new TypeError('Missing path parameter: ' + key)
    return value
  })
  const url = new URL(filled.replace(/^\/+/, ''), config.baseUrl.endsWith('/') ? config.baseUrl : config.baseUrl + '/')
  for (const parameter of parameters) {
    const value = parameterValue(input, parameter)
    if (parameter.in === 'query' && value !== undefined && value !== null) queryParameter(url, parameter, value)
  }
  return url.toString()
}
function isJson(type: string): boolean { return type === 'application/json' || type.endsWith('+json') }
function mediaType(type: string): string { return type.split(';')[0]!.trim().toLowerCase() }
function requestBody(value: unknown, description: BodyDescription | null, headers: Headers, options?: RequestOptions): BodyInit | undefined {
  if (!description) return undefined
  if (value === undefined) {
    if (description.required) throw new TypeError('Missing required request body')
    return undefined
  }
  const declared = description.content
  const selected = options?.contentType ?? headers.get('content-type') ?? declared.find(isJson) ?? declared[0]
  if (!selected || !declared.some(type => mediaType(type) === mediaType(selected))) throw new TypeError('Request media type is not declared by this operation')
  const type = mediaType(selected)
  headers.set('content-type', selected)
  if (isJson(type)) return JSON.stringify(value)
  if (type === 'application/x-www-form-urlencoded' || type === 'multipart/form-data') {
    if (type === 'multipart/form-data' && value instanceof FormData) { headers.delete('content-type'); return value }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Form bodies require an object')
    if (type === 'application/x-www-form-urlencoded') {
      const form = new URLSearchParams()
      for (const [name, field] of Object.entries(value)) {
        for (const item of Array.isArray(field) ? field : [field]) if (item != null) form.append(name, scalar(item))
      }
      return form.toString()
    }
    const form = new FormData()
    for (const [name, field] of Object.entries(value)) {
      for (const item of Array.isArray(field) ? field : [field]) {
        if (item == null) continue
        form.append(name, item instanceof Blob ? item : typeof item === 'object' ? JSON.stringify(item) : String(item))
      }
    }
    headers.delete('content-type')
    return form
  }
  if (value instanceof Blob || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value as BodyInit
  if (typeof value === 'string') return value
  throw new TypeError('Non-JSON request bodies require text or binary data')
}
async function request<T>(config: ClientConfig, method: string, route: string, input: Record<string, unknown>, parameters: Parameter[], description: BodyDescription | null, accept: string, binary: string[], options?: RequestOptions): Promise<ApiResult<T>> {
  const headers = new Headers({ Accept: accept })
  for (const [name, value] of Object.entries(config.headers ?? {})) headers.set(name, value)
  if (config.token) headers.set('authorization', 'Bearer ' + config.token)
  for (const [name, value] of Object.entries(options?.headers ?? {})) headers.set(name, value)
  const url = buildUrl(config, route, input, parameters, headers)
  const body = requestBody(input.body, description, headers, options)
  const response = await (config.fetch ?? fetch)(url, { method, headers, body, signal: options?.signal })
  const type = mediaType(response.headers.get('content-type') ?? '')
  let parsed: unknown
  if (method === 'HEAD' || response.status === 204 || response.status === 205) parsed = null
  else if (binary.includes(type)) parsed = await response.blob()
  else {
    const text = await response.text()
    // Keep malformed JSON available as evidence, without parsing other media as JSON.
    if (!text.length) parsed = type.startsWith('text/') ? '' : null
    else if (isJson(type)) { try { parsed = JSON.parse(text) } catch { parsed = text } }
    else parsed = text
  }
  return response.ok
    ? { ok: true, status: response.status, data: parsed as T, headers: response.headers }
    : { ok: false, status: response.status, error: parsed, headers: response.headers }
}

export interface components {
  schemas: {
    "Activity": { "id": number; "uuid": string; "type": string; "description": string; "subject_type"?: string; "subject_id"?: number; "causer"?: string; "properties"?: string; "team_id"?: number; "request_id"?: string; "changes"?: string; "ip_address"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "AnalyticsEvent": { "id": number; "uuid": string; "name": string; "category": string; "path"?: string; "value"?: number; "currency": string; "properties"?: string; "created_at"?: string; "updated_at"?: string }
    "Auction": { "id": number; "uuid": string; "event_id"?: number; "title"?: string; "description"?: string; "status"?: "draft" | "preview" | "open" | "closed" | "settled"; "currency"?: string; "goal_amount"?: number; "opens_at"?: string; "closes_at"?: string; "anti_snipe_minutes"?: number; "extend_on_bid_window_minutes"?: number; "max_extensions"?: number; "created_at"?: string; "updated_at"?: string }
    "AuctionItem": { "id": number; "uuid": string; "lot_number"?: number; "title"?: string; "description"?: string; "image_url"?: string; "category"?: string; "donor_name"?: string; "fair_market_value"?: number; "starting_bid"?: number; "min_increment"?: number; "buy_now_price"?: number; "reserve_price"?: number; "status"?: "open" | "closed" | "sold" | "passed"; "closes_at"?: string; "extension_count"?: number; "auction_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Author": { "id": number; "uuid": string; "name"?: string; "email"?: string; "bio"?: string; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Automation": { "id": number; "uuid": string; "name": string; "status": "draft" | "active" | "paused" | "archived"; "version": number; "trigger": string; "graph": string; "published_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "AutomationRun": { "id": number; "uuid": string; "status": "queued" | "running" | "waiting" | "completed" | "failed" | "cancelled"; "current_node_id"?: string; "version": number; "subject_type"?: string; "subject_id"?: string; "context": string; "idempotency_key": string; "started_at"?: string; "finished_at"?: string; "error"?: string; "team_id"?: number; "automation_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Bid": { "id": number; "uuid": string; "bidder_name"?: string; "bidder_email"?: string; "amount"?: number; "status"?: "leading" | "outbid" | "won" | "lost" | "invalid"; "placed_at"?: string; "auction_id"?: number; "auction_item_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Board": { "id": number; "uuid": string; "name"?: string; "description"?: string; "icon"?: string; "color"?: string; "position"?: number; "archived"?: boolean; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "BoardColumn": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "position"?: number; "card_limit"?: number; "color"?: string; "created_at"?: string; "updated_at"?: string }
    "Campaign": { "id": number; "uuid": string; "name": string; "description"?: string; "type": "email" | "sms" | "push" | "social" | "multi-channel"; "status": "draft" | "scheduled" | "sending" | "sent" | "paused" | "cancelled" | "failed" | "active" | "completed" | "archived"; "subject"?: string; "template"?: string; "text"?: string; "content"?: string; "channel_settings"?: string; "segment_definition"?: string; "from_name"?: string; "from_address"?: string; "reply_to"?: string; "timezone": string; "recurrence"?: string; "experiment_metric"?: "open_rate" | "click_rate" | "conversion_rate"; "email_list_id"?: number; "scheduled_at"?: string; "sent_at"?: string; "audience_size"?: number; "sent_count"?: number; "open_rate"?: number; "click_rate"?: number; "conversion_rate"?: number; "budget"?: number; "spent"?: number; "currency": string; "start_date"?: string; "end_date"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "CampaignSend": { "id": number; "uuid": string; "campaign_id": number; "subscriber_id"?: number; "email_list_id"?: number; "status": "queued" | "deferred" | "sending" | "sent" | "delivered" | "failed" | "undelivered" | "bounced" | "complained" | "suppressed" | "cancelled"; "channel": "email" | "sms" | "push"; "recipient": string; "idempotency_key": string; "provider_message_id"?: string; "error"?: string; "sent_at"?: string; "opened_at"?: string; "clicked_at"?: string; "delivered_at"?: string; "failed_at"?: string; "segments"?: number; "cost"?: number; "metadata"?: string; "team_id"?: number; "campaign_variant_id"?: number; "created_at"?: string; "updated_at"?: string }
    "CampaignVariant": { "id": number; "uuid": string; "name": string; "subject"?: string; "content": string; "allocation": number; "sent_count": number; "open_count": number; "click_count": number; "conversion_count": number; "is_winner": boolean; "team_id"?: number; "campaign_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Card": { "id": number; "uuid": string; "column_id"?: number; "board_id"?: number; "title"?: string; "description"?: string; "position"?: number; "created_by_user_id"?: number; "due_date"?: string; "archived"?: boolean; "board_column_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "CardComment": { "id": number; "uuid": string; "card_id"?: number; "user_id"?: number; "body"?: string; "created_at"?: string; "updated_at"?: string }
    "Cart": { "id": number; "uuid": string; "status"?: "active" | "abandoned" | "converted" | "expired"; "total_items"?: number; "subtotal"?: number; "tax_amount"?: number; "discount_amount"?: number; "total"?: number; "expires_at"?: string; "currency"?: string; "notes"?: string; "applied_coupon_id"?: string; "checkout_step"?: "cart" | "shipping" | "payment" | "placed"; "email"?: string; "shipping_name"?: string; "shipping_address"?: string; "shipping_city"?: string; "shipping_state"?: string; "shipping_zip"?: string; "discount_code"?: string; "customer_id"?: number; "coupon_id"?: number; "created_at"?: string; "updated_at"?: string }
    "CartItem": { "id": number; "uuid": string; "quantity"?: number; "unit_price"?: number; "total_price"?: number; "tax_rate"?: number; "tax_amount"?: number; "discount_percentage"?: number; "discount_amount"?: number; "product_name"?: string; "product_sku"?: string; "product_image"?: string; "notes"?: string; "cart_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Category": { "id": number; "uuid": string; "name"?: string; "description"?: string; "slug"?: string; "image_url"?: string; "is_active"?: boolean; "parent_category_id"?: number; "display_order"?: number; "created_at"?: string; "updated_at"?: string }
    "Comment": { "id": number; "uuid": string; "author_name": string; "author_email": string; "content": string; "body"?: string; "post_title"?: string; "status": "pending" | "approved" | "spam" | "trash"; "ip_address"?: string; "user_agent"?: string; "is_approved"?: boolean; "post_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "CommunicationSuppression": { "id": number; "uuid": string; "recipient": string; "channel": "email" | "sms" | "push"; "reason": "unsubscribe" | "bounce" | "complaint" | "carrier" | "manual" | "legal"; "source": string; "suppressed_at": string; "lifted_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "ConsentEvent": { "id": number; "uuid": string; "recipient": string; "channel": "email" | "sms" | "push"; "action": "requested" | "granted" | "revoked" | "confirmed" | "suppressed"; "purpose": string; "source": string; "jurisdiction"?: string; "policy_version": string; "idempotency_key"?: string; "proof"?: string; "ip_address"?: string; "occurred_at": string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Coupon": { "id": number; "uuid": string; "code"?: string; "description"?: string; "status"?: "Active" | "Scheduled" | "Expired"; "is_active"?: boolean; "discount_type"?: "fixed_amount" | "percentage"; "discount_value"?: number; "min_order_amount"?: number; "max_discount_amount"?: number; "free_product_id"?: string; "usage_limit"?: number; "usage_count"?: number; "start_date"?: string; "end_date"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Courier": { "id": number; "uuid": string; "name"?: string; "phone"?: string; "vehicle_number"?: string; "license"?: string; "status"?: "active" | "on_delivery" | "on_break" | "offline"; "latitude"?: number; "longitude"?: number; "heading"?: number; "speed"?: number; "last_ping_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Customer": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "total_spent"?: number; "last_order"?: string; "status"?: "Active" | "Inactive"; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "DeliveryRoute": { "id": number; "uuid": string; "courier"?: string; "vehicle"?: string; "stops"?: number; "delivery_time"?: number; "total_distance"?: number; "last_active"?: number; "status"?: "planned" | "active" | "completed" | "cancelled"; "started_at"?: string; "completed_at"?: string; "courier_id"?: number; "created_at"?: string; "updated_at"?: string }
    "DeliveryStop": { "id": number; "uuid": string; "sequence": number; "status": "pending" | "en_route" | "arrived" | "completed" | "failed" | "skipped"; "address": string; "latitude"?: number; "longitude"?: number; "recipient_name"?: string; "recipient_phone"?: string; "eta_at"?: string; "notified_nearby_at"?: string; "arrived_at"?: string; "completed_at"?: string; "notes"?: string; "type": "pickup" | "dropoff"; "delivery_route_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Deployment": { "id": number; "uuid": string; "commit_hash"?: string; "commit_message"?: string; "branch"?: string; "status"?: string; "environment"?: string; "duration"?: number; "author"?: string; "url"?: string; "error_log"?: string; "created_at"?: string; "updated_at"?: string }
    "DigitalDelivery": { "id": number; "uuid": string; "name"?: string; "description"?: string; "download_limit"?: number; "expiry_days"?: number; "requires_login"?: boolean; "automatic_delivery"?: boolean; "status"?: "active" | "inactive"; "created_at"?: string; "updated_at"?: string }
    "Discount": { "id": number; "uuid": string; "title": string; "code"?: string; "type": "percentage" | "fixed_amount" | "buy_x_get_y" | "volume" | "free_shipping"; "value"?: number; "scope"?: "product" | "order"; "per_item"?: boolean; "target"?: string; "buy_quantity"?: number; "buy_target"?: string; "get_quantity"?: number; "get_target"?: string; "get_percent"?: number; "max_applications"?: number; "tiers"?: string; "max_shipping"?: number; "minimum_subtotal"?: number; "minimum_quantity"?: number; "max_amount"?: number; "combines_with_product"?: boolean; "combines_with_order"?: boolean; "combines_with_shipping"?: boolean; "usage_limit"?: number; "usage_count"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string }
    "EmailIdempotency": { "id": number; "message_id"?: string; "provider"?: string; "success": boolean; "created_at"?: string; "updated_at"?: string }
    "EmailList": { "id": number; "uuid": string; "name": string; "slug"?: string; "description"?: string; "subscriber_count"?: number; "active_count"?: number; "unsubscribed_count"?: number; "bounced_count"?: number; "status": "active" | "inactive" | "archived"; "is_public"?: boolean; "double_opt_in"?: boolean; "created_at"?: string; "updated_at"?: string }
    "EmailListSubscriber": { "id": number; "uuid": string; "email_list_id": number; "subscriber_id": number; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "subscribed_at"?: string; "unsubscribed_at"?: string; "created_at"?: string; "updated_at"?: string }
    "EmailSuppression": { "id": number; "email": string; "type": "bounce" | "complaint" | "unsubscribe" | "manual"; "reason"?: string; "created_at"?: string; "updated_at"?: string }
    "EmailWebhookEvent": { "id": number; "provider": "mailgun" | "postmark" | "ses" | "sendgrid"; "processed_at": string; "created_at"?: string; "updated_at"?: string }
    "Form": { "id": number; "uuid": string; "name": string; "handle": string; "status"?: "draft" | "active" | "closed"; "settings"?: string; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "FormField": { "id": number; "name": string; "label": string; "type": "text" | "textarea" | "email" | "phone" | "select" | "checkbox" | "radio" | "date" | "file" | "currency" | "section_break"; "required"?: boolean; "position"?: number; "width"?: "full" | "half"; "options"?: string; "conditions"?: string; "form_id"?: number; "created_at"?: string; "updated_at"?: string }
    "GiftCard": { "id": number; "uuid": string; "code"?: string; "initial_balance"?: number; "current_balance"?: number; "currency"?: string; "status"?: "ACTIVE" | "USED" | "EXPIRED" | "DEACTIVATED"; "purchaser_id"?: string; "recipient_email"?: string; "recipient_name"?: string; "personal_message"?: string; "is_digital"?: boolean; "is_reloadable"?: boolean; "is_active"?: boolean; "expiry_date"?: string; "last_used_date"?: string; "template_id"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Label": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string }
    "LicenseKey": { "id": number; "uuid": string; "key"?: string; "template"?: "Standard License" | "Premium License" | "Enterprise License"; "expiry_date"?: string; "status"?: "active" | "inactive" | "unassigned" | "revoked" | "refunded"; "tier"?: "standard" | "lifetime" | "team"; "updates_until"?: string; "max_devices"?: number; "seats"?: number; "email"?: string; "purchase_reference"?: string; "payment_reference"?: string; "provider"?: string; "amount_paid"?: number; "amount_refunded"?: number; "currency"?: string; "revoked_at"?: string; "customer_id"?: number; "product_id"?: number; "order_id"?: number; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Log": { "id": number; "timestamp"?: number; "type"?: "warning" | "error" | "info" | "success"; "source"?: "file" | "cli" | "system"; "message"?: string; "project"?: string; "stacktrace"?: string; "file"?: string; "created_at"?: string; "updated_at"?: string }
    "LoyaltyPoint": { "id": number; "uuid": string; "wallet_id"?: string; "points"?: number; "source"?: string; "source_reference_id"?: string; "description"?: string; "expiry_date"?: string; "is_used"?: boolean; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "LoyaltyReward": { "id": number; "uuid": string; "name"?: string; "description"?: string; "points_required"?: number; "reward_type"?: string; "discount_percentage"?: number; "free_product_id"?: string; "is_active"?: boolean; "expiry_days"?: number; "image_url"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string }
    "MailPreference": { "id": number; "mailbox": string; "account_name": string; "signature"?: string; "display_density": "comfortable" | "default" | "compact"; "theme": "light" | "dark" | "system"; "language": "en" | "fr" | "de" | "es" | "ja"; "default_reply_behavior": "reply" | "replyAll"; "send_and_archive": boolean; "auto_advance": "newer" | "older" | "back"; "desktop_notifications": boolean; "notification_sound": "default" | "subtle" | "none"; "notification_preview": boolean; "filters": string; "blocked_senders": string; "labels": string; "load_remote_images": boolean; "show_external_content": boolean; "vacation_enabled": boolean; "vacation_start_date"?: string; "vacation_end_date"?: string; "vacation_subject"?: string; "vacation_message"?: string; "created_at"?: string; "updated_at"?: string }
    "Manufacturer": { "id": number; "uuid": string; "manufacturer"?: string; "description"?: string; "country"?: string; "featured"?: boolean; "created_at"?: string; "updated_at"?: string }
    "Menu": { "id": number; "handle": string; "name": string; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "MenuItem": { "id": number; "label": string; "url"?: string; "target"?: "_self" | "_blank"; "parent_id"?: number; "position"?: number; "visibility"?: "public" | "auth"; "menu_id"?: number; "page_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Notification": { "id": number; "uuid": string; "type": string; "data": string; "read_at"?: string; "created_at"?: string; "updated_at"?: string }
    "NotificationDelivery": { "id": number; "user_id"?: number; "channel": "email" | "sms" | "chat" | "database" | "push" | "broadcast"; "recipient": string; "subject"?: string; "body": string; "status": "pending" | "sent" | "delivered" | "failed"; "error"?: string; "metadata"?: string; "sent_at"?: string; "created_at"?: string; "updated_at"?: string }
    "Order": { "id": number; "uuid": string; "status"?: string; "total_amount"?: number; "currency"?: string; "tax_amount"?: number; "discount_amount"?: number; "delivery_fee"?: number; "tip_amount"?: number; "order_type"?: string; "delivery_address"?: string; "special_instructions"?: string; "estimated_delivery_time"?: string; "delivery_latitude"?: number; "delivery_longitude"?: number; "applied_coupon_id"?: string; "customer_id"?: number; "coupon_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Page": { "id": number; "uuid": string; "title": string; "slug"?: string; "path"?: string; "parent_id"?: number; "template": string; "blocks"?: string; "meta_description"?: string; "status"?: "draft" | "published" | "scheduled" | "archived"; "scheduled_at"?: string; "views"?: number; "published_at"?: string; "conversions"?: number; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Payment": { "id": number; "uuid": string; "amount"?: number; "method"?: "cash" | "creditCard" | "debitCard" | "paypal" | "applePay" | "googlePay" | "bankTransfer" | "giftCard"; "status"?: "pending" | "processing" | "completed" | "failed" | "refunded" | "partiallyRefunded" | "succeeded"; "currency"?: string; "reference_number"?: string; "card_last_four"?: string; "card_brand"?: string; "billing_email"?: string; "transaction_id"?: string; "payment_provider"?: string; "refund_amount"?: number; "notes"?: string; "failure_reason"?: string; "order_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Pledge": { "id": number; "uuid": string; "donor_name"?: string; "donor_email"?: string; "amount"?: number; "level"?: string; "status"?: "pending" | "confirmed" | "cancelled"; "auction_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Post": { "id": number; "uuid": string; "title": string; "slug"?: string; "poster"?: string; "content": string; "excerpt"?: string; "focus_keyword"?: string; "meta_description"?: string; "canonical_url"?: string; "views"?: number; "published_at"?: string; "status": "published" | "draft" | "archived"; "is_featured"?: boolean; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "PostPurchaseOffer": { "id": number; "uuid": string; "name": string; "headline"?: string; "message"?: string; "product_ids": string; "discount_percent"?: number; "min_quantity"?: number; "default_quantity"?: number; "max_quantity"?: number; "trigger_product_ids"?: string; "min_order_total"?: number; "window_minutes"?: number; "priority"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string }
    "PrintDevice": { "id": number; "uuid": string; "name"?: string; "mac_address"?: string; "location"?: string; "terminal"?: string; "status"?: "online" | "offline" | "warning"; "last_ping"?: number; "print_count"?: number; "created_at"?: string; "updated_at"?: string }
    "Product": { "id": number; "uuid": string; "name"?: string; "slug"?: string; "description"?: string; "price"?: number; "image_url"?: string; "is_available"?: boolean; "inventory_count"?: number; "preparation_time"?: number; "allergens"?: string; "nutritional_info"?: string; "category_id"?: number; "manufacturer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "ProductUnit": { "id": number; "uuid": string; "name"?: string; "abbreviation"?: string; "type"?: string; "description"?: string; "is_default"?: boolean; "product_id"?: number; "created_at"?: string; "updated_at"?: string }
    "ProductVariant": { "id": number; "uuid": string; "variant"?: string; "type"?: string; "description"?: string; "options"?: string; "status"?: "active" | "inactive" | "draft"; "sku"?: string; "price"?: number; "compare_at_price"?: number; "inventory_count"?: number; "product_id"?: number; "created_at"?: string; "updated_at"?: string }
    "QueryLog": { "id": number; "query": string; "normalized_query"?: string; "duration"?: number; "connection"?: string; "status"?: "completed" | "failed" | "slow"; "error"?: string; "executed_at": string; "model"?: string; "method"?: string; "line"?: number; "memory_usage"?: number; "rows_affected"?: number; "transaction_id"?: string; "tags"?: string; "affected_tables"?: string; "indexes_used"?: string; "missing_indexes"?: string; "explain_plan"?: string; "optimization_suggestions"?: string; "created_at"?: string; "updated_at"?: string }
    "Receipt": { "id": number; "uuid": string; "printer"?: string; "document"?: string; "timestamp"?: string; "status"?: "success" | "failed" | "warning"; "size"?: number; "pages"?: number; "duration"?: number; "metadata"?: string; "print_device_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Redirect": { "id": number; "from_path": string; "to_path": string; "status_code"?: number; "source"?: "slug-change" | "manual"; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Release": { "id": number; "uuid": string; "version"?: string; "type"?: string; "status"?: string; "notes"?: string; "downloads"?: number; "author"?: string; "created_at"?: string; "updated_at"?: string }
    "Request": { "id": number; "method"?: string; "path"?: string; "status_code"?: number; "duration_ms"?: number; "ip_address"?: string; "memory_usage"?: number; "user_agent"?: string; "error_message"?: string; "created_at"?: string; "updated_at"?: string; "deleted_at"?: string | null }
    "Review": { "id": number; "uuid": string; "rating"?: number; "title"?: string; "content"?: string; "is_verified_purchase"?: boolean; "is_approved"?: boolean; "is_featured"?: boolean; "helpful_votes"?: number; "unhelpful_votes"?: number; "purchase_date"?: string; "images"?: string; "product_id"?: number; "customer_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string }
    "SenderDomain": { "id": number; "uuid": string; "domain": string; "status": "pending" | "verified" | "failed" | "disabled"; "selector": string; "dns_records"?: string; "verified_at"?: string; "last_checked_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "ShippingMethod": { "id": number; "uuid": string; "name"?: string; "description"?: string; "base_rate"?: number; "free_shipping"?: number; "status"?: "active" | "inactive" | "draft"; "created_at"?: string; "updated_at"?: string }
    "ShippingRate": { "id": number; "uuid": string; "weight_from"?: number; "weight_to"?: number; "rate"?: number; "shipping_method_id"?: number; "shipping_zone_id"?: number; "created_at"?: string; "updated_at"?: string }
    "ShippingZone": { "id": number; "uuid": string; "name"?: string; "countries"?: string; "regions"?: string; "postal_codes"?: string; "status"?: "active" | "inactive" | "draft"; "shipping_method_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Site": { "id": number; "uuid": string; "name": string; "subdomain": string; "status": "active" | "suspended" | "archived"; "settings"?: string; "timezone"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "SiteDomain": { "id": number; "domain": string; "is_primary"?: boolean; "verified_at"?: string; "ssl_status"?: "pending" | "issued" | "failed"; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "SocialPost": { "id": number; "uuid": string; "content": string; "platform": "twitter" | "facebook" | "instagram" | "linkedin" | "tiktok" | "youtube"; "status": "draft" | "scheduled" | "published" | "failed"; "scheduled_at"?: string; "published_at"?: string; "likes"?: number; "shares"?: number; "comments"?: number; "reach"?: number; "image_url"?: string; "external_id"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Subscriber": { "id": number; "uuid": string; "email": string; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "unsubscribed_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "SubscriberEmail": { "id": number; "uuid": string; "email": string; "source"?: string; "subscriber_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Tag": { "id": number; "uuid": string; "name": string; "slug": string; "description"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string }
    "TaxRate": { "id": number; "uuid": string; "name"?: string; "rate"?: number; "type"?: string; "country"?: string; "region"?: "North America" | "South America" | "Europe" | "Asia" | "Africa" | "Oceania" | "Antarctica"; "status"?: "active" | "inactive"; "is_default"?: boolean; "code"?: string; "exemptible"?: boolean; "created_at"?: string; "updated_at"?: string }
    "Team": { "id": number; "uuid": string; "name"?: string; "description"?: string; "member_count"?: number; "status"?: string; "created_at"?: string; "updated_at"?: string }
    "TeamInvitation": { "id": number; "uuid": string; "team_id": number; "email": string; "role": "admin" | "member" | "viewer"; "invited_by_user_id"?: number; "accepted_by_user_id"?: number; "status": "pending" | "accepted" | "revoked" | "expired"; "delivery_status": "pending" | "sent" | "failed"; "expires_at": string; "delivered_at"?: string; "accepted_at"?: string; "created_at"?: string; "updated_at"?: string }
    "TeamMember": { "id": number; "uuid": string; "team_id": number; "user_id": number; "role": "owner" | "admin" | "member" | "viewer"; "status": "active" | "suspended"; "created_at"?: string; "updated_at"?: string }
    "Transaction": { "id": number; "uuid": string; "amount"?: number; "status"?: string; "payment_method"?: string; "transaction_reference"?: string; "loyalty_points_earned"?: number; "loyalty_points_redeemed"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string }
    "UsageEvent": { "id": number; "uuid": string; "meter": "contacts" | "email_sends" | "sms_segments" | "ai_generations" | "storage_bytes"; "quantity": number; "idempotency_key": string; "metadata"?: string; "occurred_at": string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "User": { "id": number; "uuid": string; "name"?: string; "email"?: string; "avatar"?: string; "created_at"?: string; "updated_at"?: string }
    "WaitlistProduct": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "quantity"?: number; "notification_preference"?: "sms" | "email" | "both"; "source"?: string; "notes"?: string; "status"?: "waiting" | "purchased" | "notified" | "cancelled"; "notified_at"?: string; "purchased_at"?: string; "cancelled_at"?: string; "product_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "WaitlistRestaurant": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "party_size"?: number; "check_in_time"?: string; "table_preference"?: "indoor" | "bar" | "booth" | "no_preference"; "status"?: "waiting" | "seated" | "cancelled" | "no_show"; "quoted_wait_time"?: number; "actual_wait_time"?: number; "queue_position"?: number; "seated_at"?: string; "no_show_at"?: string; "cancelled_at"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Websocket": { "id": number; "type": "disconnection" | "error" | "success"; "socket": string; "details": string; "time": number; "created_at"?: string; "updated_at"?: string }
  }
  requestSchemas: {
    "Activity": { "id": number; "uuid": string; "type": string; "description": string; "subject_type"?: string; "subject_id"?: number; "causer"?: string; "properties"?: string; "team_id"?: number; "request_id"?: string; "changes"?: string; "ip_address"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "AnalyticsEvent": { "id": number; "uuid": string; "name": string; "category": string; "path"?: string; "value"?: number; "currency": string; "properties"?: string; "created_at"?: string; "updated_at"?: string }
    "Auction": { "id": number; "uuid": string; "event_id"?: number; "title"?: string; "description"?: string; "status"?: "draft" | "preview" | "open" | "closed" | "settled"; "currency"?: string; "goal_amount"?: number; "opens_at"?: string; "closes_at"?: string; "anti_snipe_minutes"?: number; "extend_on_bid_window_minutes"?: number; "max_extensions"?: number; "created_at"?: string; "updated_at"?: string }
    "AuctionItem": { "id": number; "uuid": string; "lot_number"?: number; "title"?: string; "description"?: string; "image_url"?: string; "category"?: string; "donor_name"?: string; "fair_market_value"?: number; "starting_bid"?: number; "min_increment"?: number; "buy_now_price"?: number; "reserve_price"?: number; "status"?: "open" | "closed" | "sold" | "passed"; "closes_at"?: string; "extension_count"?: number; "auction_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Author": { "id": number; "uuid": string; "name"?: string; "email"?: string; "bio"?: string; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Automation": { "id": number; "uuid": string; "name": string; "status": "draft" | "active" | "paused" | "archived"; "version": number; "trigger": string; "graph": string; "published_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "AutomationRun": { "id": number; "uuid": string; "status": "queued" | "running" | "waiting" | "completed" | "failed" | "cancelled"; "current_node_id"?: string; "version": number; "subject_type"?: string; "subject_id"?: string; "context": string; "idempotency_key": string; "started_at"?: string; "finished_at"?: string; "error"?: string; "team_id"?: number; "automation_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Bid": { "id": number; "uuid": string; "bidder_name"?: string; "bidder_email"?: string; "amount"?: number; "status"?: "leading" | "outbid" | "won" | "lost" | "invalid"; "placed_at"?: string; "auction_id"?: number; "auction_item_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Board": { "id": number; "uuid": string; "name"?: string; "description"?: string; "icon"?: string; "color"?: string; "position"?: number; "archived"?: boolean; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "BoardColumn": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "position"?: number; "card_limit"?: number; "color"?: string; "created_at"?: string; "updated_at"?: string }
    "Campaign": { "id": number; "uuid": string; "name": string; "description"?: string; "type": "email" | "sms" | "push" | "social" | "multi-channel"; "status": "draft" | "scheduled" | "sending" | "sent" | "paused" | "cancelled" | "failed" | "active" | "completed" | "archived"; "subject"?: string; "template"?: string; "text"?: string; "content"?: string; "channel_settings"?: string; "segment_definition"?: string; "from_name"?: string; "from_address"?: string; "reply_to"?: string; "timezone": string; "recurrence"?: string; "experiment_metric"?: "open_rate" | "click_rate" | "conversion_rate"; "email_list_id"?: number; "scheduled_at"?: string; "sent_at"?: string; "audience_size"?: number; "sent_count"?: number; "open_rate"?: number; "click_rate"?: number; "conversion_rate"?: number; "budget"?: number; "spent"?: number; "currency": string; "start_date"?: string; "end_date"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "CampaignSend": { "id": number; "uuid": string; "campaign_id": number; "subscriber_id"?: number; "email_list_id"?: number; "status": "queued" | "deferred" | "sending" | "sent" | "delivered" | "failed" | "undelivered" | "bounced" | "complained" | "suppressed" | "cancelled"; "channel": "email" | "sms" | "push"; "recipient": string; "idempotency_key": string; "provider_message_id"?: string; "error"?: string; "sent_at"?: string; "opened_at"?: string; "clicked_at"?: string; "delivered_at"?: string; "failed_at"?: string; "segments"?: number; "cost"?: number; "metadata"?: string; "team_id"?: number; "campaign_variant_id"?: number; "created_at"?: string; "updated_at"?: string }
    "CampaignVariant": { "id": number; "uuid": string; "name": string; "subject"?: string; "content": string; "allocation": number; "sent_count": number; "open_count": number; "click_count": number; "conversion_count": number; "is_winner": boolean; "team_id"?: number; "campaign_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Card": { "id": number; "uuid": string; "column_id"?: number; "board_id"?: number; "title"?: string; "description"?: string; "position"?: number; "created_by_user_id"?: number; "due_date"?: string; "archived"?: boolean; "board_column_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "CardComment": { "id": number; "uuid": string; "card_id"?: number; "user_id"?: number; "body"?: string; "created_at"?: string; "updated_at"?: string }
    "Cart": { "id": number; "uuid": string; "status"?: "active" | "abandoned" | "converted" | "expired"; "total_items"?: number; "subtotal"?: number; "tax_amount"?: number; "discount_amount"?: number; "total"?: number; "expires_at"?: string; "currency"?: string; "notes"?: string; "applied_coupon_id"?: string; "checkout_step"?: "cart" | "shipping" | "payment" | "placed"; "email"?: string; "shipping_name"?: string; "shipping_address"?: string; "shipping_city"?: string; "shipping_state"?: string; "shipping_zip"?: string; "discount_code"?: string; "customer_id"?: number; "coupon_id"?: number; "created_at"?: string; "updated_at"?: string }
    "CartItem": { "id": number; "uuid": string; "quantity"?: number; "unit_price"?: number; "total_price"?: number; "tax_rate"?: number; "tax_amount"?: number; "discount_percentage"?: number; "discount_amount"?: number; "product_name"?: string; "product_sku"?: string; "product_image"?: string; "notes"?: string; "cart_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Category": { "id": number; "uuid": string; "name"?: string; "description"?: string; "slug"?: string; "image_url"?: string; "is_active"?: boolean; "parent_category_id"?: number; "display_order"?: number; "created_at"?: string; "updated_at"?: string }
    "Comment": { "id": number; "uuid": string; "author_name": string; "author_email": string; "content": string; "body"?: string; "post_title"?: string; "status": "pending" | "approved" | "spam" | "trash"; "ip_address"?: string; "user_agent"?: string; "is_approved"?: boolean; "post_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "CommunicationSuppression": { "id": number; "uuid": string; "recipient": string; "channel": "email" | "sms" | "push"; "reason": "unsubscribe" | "bounce" | "complaint" | "carrier" | "manual" | "legal"; "source": string; "suppressed_at": string; "lifted_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "ConsentEvent": { "id": number; "uuid": string; "recipient": string; "channel": "email" | "sms" | "push"; "action": "requested" | "granted" | "revoked" | "confirmed" | "suppressed"; "purpose": string; "source": string; "jurisdiction"?: string; "policy_version": string; "idempotency_key"?: string; "proof"?: string; "ip_address"?: string; "occurred_at": string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Coupon": { "id": number; "uuid": string; "code"?: string; "description"?: string; "status"?: "Active" | "Scheduled" | "Expired"; "is_active"?: boolean; "discount_type"?: "fixed_amount" | "percentage"; "discount_value"?: number; "min_order_amount"?: number; "max_discount_amount"?: number; "free_product_id"?: string; "usage_limit"?: number; "usage_count"?: number; "start_date"?: string; "end_date"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Courier": { "id": number; "uuid": string; "name"?: string; "phone"?: string; "vehicle_number"?: string; "license"?: string; "status"?: "active" | "on_delivery" | "on_break" | "offline"; "latitude"?: number; "longitude"?: number; "heading"?: number; "speed"?: number; "last_ping_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Customer": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "total_spent"?: number; "last_order"?: string; "status"?: "Active" | "Inactive"; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "DeliveryRoute": { "id": number; "uuid": string; "courier"?: string; "vehicle"?: string; "stops"?: number; "delivery_time"?: number; "total_distance"?: number; "last_active"?: number; "status"?: "planned" | "active" | "completed" | "cancelled"; "started_at"?: string; "completed_at"?: string; "courier_id"?: number; "created_at"?: string; "updated_at"?: string }
    "DeliveryStop": { "id": number; "uuid": string; "sequence": number; "status": "pending" | "en_route" | "arrived" | "completed" | "failed" | "skipped"; "address": string; "latitude"?: number; "longitude"?: number; "recipient_name"?: string; "recipient_phone"?: string; "eta_at"?: string; "notified_nearby_at"?: string; "arrived_at"?: string; "completed_at"?: string; "notes"?: string; "type": "pickup" | "dropoff"; "delivery_route_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Deployment": { "id": number; "uuid": string; "commit_hash"?: string; "commit_message"?: string; "branch"?: string; "status"?: string; "environment"?: string; "duration"?: number; "author"?: string; "url"?: string; "error_log"?: string; "created_at"?: string; "updated_at"?: string }
    "DigitalDelivery": { "id": number; "uuid": string; "name"?: string; "description"?: string; "download_limit"?: number; "expiry_days"?: number; "requires_login"?: boolean; "automatic_delivery"?: boolean; "status"?: "active" | "inactive"; "created_at"?: string; "updated_at"?: string }
    "Discount": { "id": number; "uuid": string; "title": string; "code"?: string; "type": "percentage" | "fixed_amount" | "buy_x_get_y" | "volume" | "free_shipping"; "value"?: number; "scope"?: "product" | "order"; "per_item"?: boolean; "target"?: string; "buy_quantity"?: number; "buy_target"?: string; "get_quantity"?: number; "get_target"?: string; "get_percent"?: number; "max_applications"?: number; "tiers"?: string; "max_shipping"?: number; "minimum_subtotal"?: number; "minimum_quantity"?: number; "max_amount"?: number; "combines_with_product"?: boolean; "combines_with_order"?: boolean; "combines_with_shipping"?: boolean; "usage_limit"?: number; "usage_count"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string }
    "EmailIdempotency": { "id": number; "message_id"?: string; "provider"?: string; "success": boolean; "created_at"?: string; "updated_at"?: string }
    "EmailList": { "id": number; "uuid": string; "name": string; "slug"?: string; "description"?: string; "subscriber_count"?: number; "active_count"?: number; "unsubscribed_count"?: number; "bounced_count"?: number; "status": "active" | "inactive" | "archived"; "is_public"?: boolean; "double_opt_in"?: boolean; "created_at"?: string; "updated_at"?: string }
    "EmailListSubscriber": { "id": number; "uuid": string; "email_list_id": number; "subscriber_id": number; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "subscribed_at"?: string; "unsubscribed_at"?: string; "created_at"?: string; "updated_at"?: string }
    "EmailSuppression": { "id": number; "email": string; "type": "bounce" | "complaint" | "unsubscribe" | "manual"; "reason"?: string; "created_at"?: string; "updated_at"?: string }
    "EmailWebhookEvent": { "id": number; "provider": "mailgun" | "postmark" | "ses" | "sendgrid"; "processed_at": string; "created_at"?: string; "updated_at"?: string }
    "Form": { "id": number; "uuid": string; "name": string; "handle": string; "status"?: "draft" | "active" | "closed"; "settings"?: string; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "FormField": { "id": number; "name": string; "label": string; "type": "text" | "textarea" | "email" | "phone" | "select" | "checkbox" | "radio" | "date" | "file" | "currency" | "section_break"; "required"?: boolean; "position"?: number; "width"?: "full" | "half"; "options"?: string; "conditions"?: string; "form_id"?: number; "created_at"?: string; "updated_at"?: string }
    "GiftCard": { "id": number; "uuid": string; "code"?: string; "initial_balance"?: number; "current_balance"?: number; "currency"?: string; "status"?: "ACTIVE" | "USED" | "EXPIRED" | "DEACTIVATED"; "purchaser_id"?: string; "recipient_email"?: string; "recipient_name"?: string; "personal_message"?: string; "is_digital"?: boolean; "is_reloadable"?: boolean; "is_active"?: boolean; "expiry_date"?: string; "last_used_date"?: string; "template_id"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Label": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string }
    "LicenseKey": { "id": number; "uuid": string; "key"?: string; "template"?: "Standard License" | "Premium License" | "Enterprise License"; "expiry_date"?: string; "status"?: "active" | "inactive" | "unassigned" | "revoked" | "refunded"; "tier"?: "standard" | "lifetime" | "team"; "updates_until"?: string; "max_devices"?: number; "seats"?: number; "email"?: string; "purchase_reference"?: string; "payment_reference"?: string; "provider"?: string; "amount_paid"?: number; "amount_refunded"?: number; "currency"?: string; "revoked_at"?: string; "customer_id"?: number; "product_id"?: number; "order_id"?: number; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Log": { "id": number; "timestamp"?: number; "type"?: "warning" | "error" | "info" | "success"; "source"?: "file" | "cli" | "system"; "message"?: string; "project"?: string; "stacktrace"?: string; "file"?: string; "created_at"?: string; "updated_at"?: string }
    "LoyaltyPoint": { "id": number; "uuid": string; "wallet_id"?: string; "points"?: number; "source"?: string; "source_reference_id"?: string; "description"?: string; "expiry_date"?: string; "is_used"?: boolean; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "LoyaltyReward": { "id": number; "uuid": string; "name"?: string; "description"?: string; "points_required"?: number; "reward_type"?: string; "discount_percentage"?: number; "free_product_id"?: string; "is_active"?: boolean; "expiry_days"?: number; "image_url"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string }
    "MailPreference": { "id": number; "mailbox": string; "account_name": string; "signature"?: string; "display_density": "comfortable" | "default" | "compact"; "theme": "light" | "dark" | "system"; "language": "en" | "fr" | "de" | "es" | "ja"; "default_reply_behavior": "reply" | "replyAll"; "send_and_archive": boolean; "auto_advance": "newer" | "older" | "back"; "desktop_notifications": boolean; "notification_sound": "default" | "subtle" | "none"; "notification_preview": boolean; "filters": string; "blocked_senders": string; "labels": string; "load_remote_images": boolean; "show_external_content": boolean; "vacation_enabled": boolean; "vacation_start_date"?: string; "vacation_end_date"?: string; "vacation_subject"?: string; "vacation_message"?: string; "created_at"?: string; "updated_at"?: string }
    "Manufacturer": { "id": number; "uuid": string; "manufacturer"?: string; "description"?: string; "country"?: string; "featured"?: boolean; "created_at"?: string; "updated_at"?: string }
    "Menu": { "id": number; "handle": string; "name": string; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "MenuItem": { "id": number; "label": string; "url"?: string; "target"?: "_self" | "_blank"; "parent_id"?: number; "position"?: number; "visibility"?: "public" | "auth"; "menu_id"?: number; "page_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Notification": { "id": number; "uuid": string; "type": string; "data": string; "read_at"?: string; "created_at"?: string; "updated_at"?: string }
    "NotificationDelivery": { "id": number; "user_id"?: number; "channel": "email" | "sms" | "chat" | "database" | "push" | "broadcast"; "recipient": string; "subject"?: string; "body": string; "status": "pending" | "sent" | "delivered" | "failed"; "error"?: string; "metadata"?: string; "sent_at"?: string; "created_at"?: string; "updated_at"?: string }
    "Order": { "id": number; "uuid": string; "status"?: string; "total_amount"?: number; "currency"?: string; "tax_amount"?: number; "discount_amount"?: number; "delivery_fee"?: number; "tip_amount"?: number; "order_type"?: string; "delivery_address"?: string; "special_instructions"?: string; "estimated_delivery_time"?: string; "delivery_latitude"?: number; "delivery_longitude"?: number; "applied_coupon_id"?: string; "customer_id"?: number; "coupon_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Page": { "id": number; "uuid": string; "title": string; "slug"?: string; "path"?: string; "parent_id"?: number; "template": string; "blocks"?: string; "meta_description"?: string; "status"?: "draft" | "published" | "scheduled" | "archived"; "scheduled_at"?: string; "views"?: number; "published_at"?: string; "conversions"?: number; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Payment": { "id": number; "uuid": string; "amount"?: number; "method"?: "cash" | "creditCard" | "debitCard" | "paypal" | "applePay" | "googlePay" | "bankTransfer" | "giftCard"; "status"?: "pending" | "processing" | "completed" | "failed" | "refunded" | "partiallyRefunded" | "succeeded"; "currency"?: string; "reference_number"?: string; "card_last_four"?: string; "card_brand"?: string; "billing_email"?: string; "transaction_id"?: string; "payment_provider"?: string; "refund_amount"?: number; "notes"?: string; "failure_reason"?: string; "order_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Pledge": { "id": number; "uuid": string; "donor_name"?: string; "donor_email"?: string; "amount"?: number; "level"?: string; "status"?: "pending" | "confirmed" | "cancelled"; "auction_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Post": { "id": number; "uuid": string; "title": string; "slug"?: string; "poster"?: string; "content": string; "excerpt"?: string; "focus_keyword"?: string; "meta_description"?: string; "canonical_url"?: string; "views"?: number; "published_at"?: string; "status": "published" | "draft" | "archived"; "is_featured"?: boolean; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "PostPurchaseOffer": { "id": number; "uuid": string; "name": string; "headline"?: string; "message"?: string; "product_ids": string; "discount_percent"?: number; "min_quantity"?: number; "default_quantity"?: number; "max_quantity"?: number; "trigger_product_ids"?: string; "min_order_total"?: number; "window_minutes"?: number; "priority"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string }
    "PrintDevice": { "id": number; "uuid": string; "name"?: string; "mac_address"?: string; "location"?: string; "terminal"?: string; "status"?: "online" | "offline" | "warning"; "last_ping"?: number; "print_count"?: number; "created_at"?: string; "updated_at"?: string }
    "Product": { "id": number; "uuid": string; "name"?: string; "slug"?: string; "description"?: string; "price"?: number; "image_url"?: string; "is_available"?: boolean; "inventory_count"?: number; "preparation_time"?: number; "allergens"?: string; "nutritional_info"?: string; "category_id"?: number; "manufacturer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "ProductUnit": { "id": number; "uuid": string; "name"?: string; "abbreviation"?: string; "type"?: string; "description"?: string; "is_default"?: boolean; "product_id"?: number; "created_at"?: string; "updated_at"?: string }
    "ProductVariant": { "id": number; "uuid": string; "variant"?: string; "type"?: string; "description"?: string; "options"?: string; "status"?: "active" | "inactive" | "draft"; "sku"?: string; "price"?: number; "compare_at_price"?: number; "inventory_count"?: number; "product_id"?: number; "created_at"?: string; "updated_at"?: string }
    "QueryLog": { "id": number; "query": string; "normalized_query"?: string; "duration"?: number; "connection"?: string; "status"?: "completed" | "failed" | "slow"; "error"?: string; "executed_at": string; "model"?: string; "method"?: string; "line"?: number; "memory_usage"?: number; "rows_affected"?: number; "transaction_id"?: string; "tags"?: string; "affected_tables"?: string; "indexes_used"?: string; "missing_indexes"?: string; "explain_plan"?: string; "optimization_suggestions"?: string; "created_at"?: string; "updated_at"?: string }
    "Receipt": { "id": number; "uuid": string; "printer"?: string; "document"?: string; "timestamp"?: string; "status"?: "success" | "failed" | "warning"; "size"?: number; "pages"?: number; "duration"?: number; "metadata"?: string; "print_device_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Redirect": { "id": number; "from_path": string; "to_path": string; "status_code"?: number; "source"?: "slug-change" | "manual"; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Release": { "id": number; "uuid": string; "version"?: string; "type"?: string; "status"?: string; "notes"?: string; "downloads"?: number; "author"?: string; "created_at"?: string; "updated_at"?: string }
    "Request": { "id": number; "method"?: string; "path"?: string; "status_code"?: number; "duration_ms"?: number; "ip_address"?: string; "memory_usage"?: number; "user_agent"?: string; "error_message"?: string; "created_at"?: string; "updated_at"?: string; "deleted_at"?: string | null }
    "Review": { "id": number; "uuid": string; "rating"?: number; "title"?: string; "content"?: string; "is_verified_purchase"?: boolean; "is_approved"?: boolean; "is_featured"?: boolean; "helpful_votes"?: number; "unhelpful_votes"?: number; "purchase_date"?: string; "images"?: string; "product_id"?: number; "customer_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string }
    "SenderDomain": { "id": number; "uuid": string; "domain": string; "status": "pending" | "verified" | "failed" | "disabled"; "selector": string; "dns_records"?: string; "verified_at"?: string; "last_checked_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "ShippingMethod": { "id": number; "uuid": string; "name"?: string; "description"?: string; "base_rate"?: number; "free_shipping"?: number; "status"?: "active" | "inactive" | "draft"; "created_at"?: string; "updated_at"?: string }
    "ShippingRate": { "id": number; "uuid": string; "weight_from"?: number; "weight_to"?: number; "rate"?: number; "shipping_method_id"?: number; "shipping_zone_id"?: number; "created_at"?: string; "updated_at"?: string }
    "ShippingZone": { "id": number; "uuid": string; "name"?: string; "countries"?: string; "regions"?: string; "postal_codes"?: string; "status"?: "active" | "inactive" | "draft"; "shipping_method_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Site": { "id": number; "uuid": string; "name": string; "subdomain": string; "status": "active" | "suspended" | "archived"; "settings"?: string; "timezone"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "SiteDomain": { "id": number; "domain": string; "is_primary"?: boolean; "verified_at"?: string; "ssl_status"?: "pending" | "issued" | "failed"; "site_id"?: number; "created_at"?: string; "updated_at"?: string }
    "SocialPost": { "id": number; "uuid": string; "content": string; "platform": "twitter" | "facebook" | "instagram" | "linkedin" | "tiktok" | "youtube"; "status": "draft" | "scheduled" | "published" | "failed"; "scheduled_at"?: string; "published_at"?: string; "likes"?: number; "shares"?: number; "comments"?: number; "reach"?: number; "image_url"?: string; "external_id"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Subscriber": { "id": number; "uuid": string; "email": string; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "unsubscribed_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }
    "SubscriberEmail": { "id": number; "uuid": string; "email": string; "source"?: string; "subscriber_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Tag": { "id": number; "uuid": string; "name": string; "slug": string; "description"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string }
    "TaxRate": { "id": number; "uuid": string; "name"?: string; "rate"?: number; "type"?: string; "country"?: string; "region"?: "North America" | "South America" | "Europe" | "Asia" | "Africa" | "Oceania" | "Antarctica"; "status"?: "active" | "inactive"; "is_default"?: boolean; "code"?: string; "exemptible"?: boolean; "created_at"?: string; "updated_at"?: string }
    "Team": { "id": number; "uuid": string; "name"?: string; "description"?: string; "member_count"?: number; "status"?: string; "created_at"?: string; "updated_at"?: string }
    "TeamInvitation": { "id": number; "uuid": string; "team_id": number; "email": string; "role": "admin" | "member" | "viewer"; "invited_by_user_id"?: number; "accepted_by_user_id"?: number; "status": "pending" | "accepted" | "revoked" | "expired"; "delivery_status": "pending" | "sent" | "failed"; "expires_at": string; "delivered_at"?: string; "accepted_at"?: string; "created_at"?: string; "updated_at"?: string }
    "TeamMember": { "id": number; "uuid": string; "team_id": number; "user_id": number; "role": "owner" | "admin" | "member" | "viewer"; "status": "active" | "suspended"; "created_at"?: string; "updated_at"?: string }
    "Transaction": { "id": number; "uuid": string; "amount"?: number; "status"?: string; "payment_method"?: string; "transaction_reference"?: string; "loyalty_points_earned"?: number; "loyalty_points_redeemed"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string }
    "UsageEvent": { "id": number; "uuid": string; "meter": "contacts" | "email_sends" | "sms_segments" | "ai_generations" | "storage_bytes"; "quantity": number; "idempotency_key": string; "metadata"?: string; "occurred_at": string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }
    "User": { "id": number; "uuid": string; "name"?: string; "email"?: string; "avatar"?: string; "created_at"?: string; "updated_at"?: string }
    "WaitlistProduct": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "quantity"?: number; "notification_preference"?: "sms" | "email" | "both"; "source"?: string; "notes"?: string; "status"?: "waiting" | "purchased" | "notified" | "cancelled"; "notified_at"?: string; "purchased_at"?: string; "cancelled_at"?: string; "product_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "WaitlistRestaurant": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "party_size"?: number; "check_in_time"?: string; "table_preference"?: "indoor" | "bar" | "booth" | "no_preference"; "status"?: "waiting" | "seated" | "cancelled" | "no_show"; "quoted_wait_time"?: number; "actual_wait_time"?: number; "queue_position"?: number; "seated_at"?: string; "no_show_at"?: string; "cancelled_at"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }
    "Websocket": { "id": number; "type": "disconnection" | "error" | "success"; "socket": string; "details": string; "time": number; "created_at"?: string; "updated_at"?: string }
  }
}

export function createClient(config: ClientConfig) {
  return {
    config,
  /**
   * GET /_stacks/email/unsubscribe/{token}
   */
  getStacksEmailUnsubscribeToken(input: { "token": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/_stacks/email/unsubscribe/{token}", input ?? {}, [{"name":"token","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /_stacks/email/unsubscribe/{token}
   */
  postStacksEmailUnsubscribeToken(input: { "token": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/_stacks/email/unsubscribe/{token}", input ?? {}, [{"name":"token","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /_stacks/mail/preview
   */
  getStacksMailPreview(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/_stacks/mail/preview", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /_stacks/mail/preview/{name}
   */
  getStacksMailPreviewName(input: { "name": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/_stacks/mail/preview/{name}", input ?? {}, [{"name":"name","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /_stacks/mail/preview/{name}/raw
   */
  getStacksMailPreviewNameRaw(input: { "name": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/_stacks/mail/preview/{name}/raw", input ?? {}, [{"name":"name","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/activities
   */
  getActivities(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "type": string; "description": string; "subject_type"?: string; "subject_id"?: number; "causer"?: string; "properties"?: string; "team_id"?: number; "request_id"?: string; "changes"?: string; "ip_address"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/activities", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/activities/{id}
   */
  getActivitiesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "type": string; "description": string; "subject_type"?: string; "subject_id"?: number; "causer"?: string; "properties"?: string; "team_id"?: number; "request_id"?: string; "changes"?: string; "ip_address"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/activities/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/analytics-events
   */
  getAnalyticsEvents(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name": string; "category": string; "path"?: string; "value"?: number; "currency": string; "properties"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/analytics-events", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/analytics-events
   */
  postAnalyticsEvents(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "category": string; "path"?: string; "value"?: number; "currency": string; "properties"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/analytics-events", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/analytics-events/bulk-delete
   */
  postAnalyticsEventsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/analytics-events/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/analytics-events/{id}
   */
  getAnalyticsEventsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "category": string; "path"?: string; "value"?: number; "currency": string; "properties"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/analytics-events/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/analytics-events/{id}
   */
  deleteAnalyticsEventsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "category": string; "path"?: string; "value"?: number; "currency": string; "properties"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/analytics-events/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/auction-items
   */
  getAuctionItems(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "lot_number"?: number; "title"?: string; "description"?: string; "image_url"?: string; "category"?: string; "donor_name"?: string; "fair_market_value"?: number; "starting_bid"?: number; "min_increment"?: number; "buy_now_price"?: number; "reserve_price"?: number; "status"?: "open" | "closed" | "sold" | "passed"; "closes_at"?: string; "extension_count"?: number; "auction_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/auction-items", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/auction-items
   */
  postAuctionItems(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "lot_number"?: number; "title"?: string; "description"?: string; "image_url"?: string; "category"?: string; "donor_name"?: string; "fair_market_value"?: number; "starting_bid"?: number; "min_increment"?: number; "buy_now_price"?: number; "reserve_price"?: number; "status"?: "open" | "closed" | "sold" | "passed"; "closes_at"?: string; "extension_count"?: number; "auction_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/auction-items", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/auction-items/bulk-delete
   */
  postAuctionItemsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/auction-items/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/auction-items/{id}
   */
  getAuctionItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "lot_number"?: number; "title"?: string; "description"?: string; "image_url"?: string; "category"?: string; "donor_name"?: string; "fair_market_value"?: number; "starting_bid"?: number; "min_increment"?: number; "buy_now_price"?: number; "reserve_price"?: number; "status"?: "open" | "closed" | "sold" | "passed"; "closes_at"?: string; "extension_count"?: number; "auction_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/auction-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/auction-items/{id}
   */
  putAuctionItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "lot_number"?: number; "title"?: string; "description"?: string; "image_url"?: string; "category"?: string; "donor_name"?: string; "fair_market_value"?: number; "starting_bid"?: number; "min_increment"?: number; "buy_now_price"?: number; "reserve_price"?: number; "status"?: "open" | "closed" | "sold" | "passed"; "closes_at"?: string; "extension_count"?: number; "auction_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/auction-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/auction-items/{id}
   */
  deleteAuctionItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "lot_number"?: number; "title"?: string; "description"?: string; "image_url"?: string; "category"?: string; "donor_name"?: string; "fair_market_value"?: number; "starting_bid"?: number; "min_increment"?: number; "buy_now_price"?: number; "reserve_price"?: number; "status"?: "open" | "closed" | "sold" | "passed"; "closes_at"?: string; "extension_count"?: number; "auction_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/auction-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/auction-items/{id}
   */
  patchAuctionItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "lot_number"?: number; "title"?: string; "description"?: string; "image_url"?: string; "category"?: string; "donor_name"?: string; "fair_market_value"?: number; "starting_bid"?: number; "min_increment"?: number; "buy_now_price"?: number; "reserve_price"?: number; "status"?: "open" | "closed" | "sold" | "passed"; "closes_at"?: string; "extension_count"?: number; "auction_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/auction-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/auctions
   */
  getAuctions(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "event_id"?: number; "title"?: string; "description"?: string; "status"?: "draft" | "preview" | "open" | "closed" | "settled"; "currency"?: string; "goal_amount"?: number; "opens_at"?: string; "closes_at"?: string; "anti_snipe_minutes"?: number; "extend_on_bid_window_minutes"?: number; "max_extensions"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/auctions", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/auctions
   */
  postAuctions(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "event_id"?: number; "title"?: string; "description"?: string; "status"?: "draft" | "preview" | "open" | "closed" | "settled"; "currency"?: string; "goal_amount"?: number; "opens_at"?: string; "closes_at"?: string; "anti_snipe_minutes"?: number; "extend_on_bid_window_minutes"?: number; "max_extensions"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/auctions", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/auctions/bulk-delete
   */
  postAuctionsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/auctions/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/auctions/{id}
   */
  getAuctionsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "event_id"?: number; "title"?: string; "description"?: string; "status"?: "draft" | "preview" | "open" | "closed" | "settled"; "currency"?: string; "goal_amount"?: number; "opens_at"?: string; "closes_at"?: string; "anti_snipe_minutes"?: number; "extend_on_bid_window_minutes"?: number; "max_extensions"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/auctions/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/auctions/{id}
   */
  putAuctionsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "event_id"?: number; "title"?: string; "description"?: string; "status"?: "draft" | "preview" | "open" | "closed" | "settled"; "currency"?: string; "goal_amount"?: number; "opens_at"?: string; "closes_at"?: string; "anti_snipe_minutes"?: number; "extend_on_bid_window_minutes"?: number; "max_extensions"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/auctions/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/auctions/{id}
   */
  deleteAuctionsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "event_id"?: number; "title"?: string; "description"?: string; "status"?: "draft" | "preview" | "open" | "closed" | "settled"; "currency"?: string; "goal_amount"?: number; "opens_at"?: string; "closes_at"?: string; "anti_snipe_minutes"?: number; "extend_on_bid_window_minutes"?: number; "max_extensions"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/auctions/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/auctions/{id}
   */
  patchAuctionsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "event_id"?: number; "title"?: string; "description"?: string; "status"?: "draft" | "preview" | "open" | "closed" | "settled"; "currency"?: string; "goal_amount"?: number; "opens_at"?: string; "closes_at"?: string; "anti_snipe_minutes"?: number; "extend_on_bid_window_minutes"?: number; "max_extensions"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/auctions/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/authors
   */
  getAuthors(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "email"?: string; "bio"?: string; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/authors", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/authors
   */
  postAuthors(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "bio"?: string; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/authors", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/authors/bulk-delete
   */
  postAuthorsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/authors/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/authors/{id}
   */
  getAuthorsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "bio"?: string; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/authors/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/authors/{id}
   */
  putAuthorsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "bio"?: string; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/authors/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/authors/{id}
   */
  deleteAuthorsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "bio"?: string; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/authors/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/authors/{id}
   */
  patchAuthorsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "bio"?: string; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/authors/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/automation-runs
   */
  getAutomationRuns(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "status": "queued" | "running" | "waiting" | "completed" | "failed" | "cancelled"; "current_node_id"?: string; "version": number; "subject_type"?: string; "subject_id"?: string; "context": string; "idempotency_key": string; "started_at"?: string; "finished_at"?: string; "error"?: string; "team_id"?: number; "automation_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/automation-runs", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/automation-runs/{id}
   */
  getAutomationRunsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "status": "queued" | "running" | "waiting" | "completed" | "failed" | "cancelled"; "current_node_id"?: string; "version": number; "subject_type"?: string; "subject_id"?: string; "context": string; "idempotency_key": string; "started_at"?: string; "finished_at"?: string; "error"?: string; "team_id"?: number; "automation_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/automation-runs/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/automations
   */
  getAutomations(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name": string; "status": "draft" | "active" | "paused" | "archived"; "version": number; "trigger": string; "graph": string; "published_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/automations", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/automations
   */
  postAutomations(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "status": "draft" | "active" | "paused" | "archived"; "version": number; "trigger": string; "graph": string; "published_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/automations", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/automations/bulk-delete
   */
  postAutomationsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/automations/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/automations/{id}
   */
  getAutomationsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "status": "draft" | "active" | "paused" | "archived"; "version": number; "trigger": string; "graph": string; "published_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/automations/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/automations/{id}
   */
  putAutomationsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "status": "draft" | "active" | "paused" | "archived"; "version": number; "trigger": string; "graph": string; "published_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/automations/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/automations/{id}
   */
  deleteAutomationsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "status": "draft" | "active" | "paused" | "archived"; "version": number; "trigger": string; "graph": string; "published_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/automations/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/automations/{id}
   */
  patchAutomationsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "status": "draft" | "active" | "paused" | "archived"; "version": number; "trigger": string; "graph": string; "published_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/automations/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/bids
   */
  getBids(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "bidder_name"?: string; "bidder_email"?: string; "amount"?: number; "status"?: "leading" | "outbid" | "won" | "lost" | "invalid"; "placed_at"?: string; "auction_id"?: number; "auction_item_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/bids", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/bids/{id}
   */
  getBidsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "bidder_name"?: string; "bidder_email"?: string; "amount"?: number; "status"?: "leading" | "outbid" | "won" | "lost" | "invalid"; "placed_at"?: string; "auction_id"?: number; "auction_item_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/bids/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/board-columns
   */
  getBoardColumns(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "board_id"?: number; "name"?: string; "position"?: number; "card_limit"?: number; "color"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/board-columns", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/board-columns
   */
  postBoardColumns(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "position"?: number; "card_limit"?: number; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/board-columns", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/board-columns/bulk-delete
   */
  postBoardColumnsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/board-columns/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/board-columns/{id}
   */
  getBoardColumnsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "position"?: number; "card_limit"?: number; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/board-columns/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/board-columns/{id}
   */
  putBoardColumnsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "position"?: number; "card_limit"?: number; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/board-columns/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/board-columns/{id}
   */
  deleteBoardColumnsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "position"?: number; "card_limit"?: number; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/board-columns/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/board-columns/{id}
   */
  patchBoardColumnsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "position"?: number; "card_limit"?: number; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/board-columns/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/boards
   */
  getBoards(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "description"?: string; "icon"?: string; "color"?: string; "position"?: number; "archived"?: boolean; "team_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/boards", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/boards
   */
  postBoards(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "icon"?: string; "color"?: string; "position"?: number; "archived"?: boolean; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/boards", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/boards/bulk-delete
   */
  postBoardsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/boards/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/boards/{id}
   */
  getBoardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "icon"?: string; "color"?: string; "position"?: number; "archived"?: boolean; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/boards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/boards/{id}
   */
  putBoardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "icon"?: string; "color"?: string; "position"?: number; "archived"?: boolean; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/boards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/boards/{id}
   */
  deleteBoardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "icon"?: string; "color"?: string; "position"?: number; "archived"?: boolean; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/boards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/boards/{id}
   */
  patchBoardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "icon"?: string; "color"?: string; "position"?: number; "archived"?: boolean; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/boards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/campaign-sends
   */
  getCampaignSends(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "campaign_id": number; "subscriber_id"?: number; "email_list_id"?: number; "status": "queued" | "deferred" | "sending" | "sent" | "delivered" | "failed" | "undelivered" | "bounced" | "complained" | "suppressed" | "cancelled"; "channel": "email" | "sms" | "push"; "recipient": string; "idempotency_key": string; "provider_message_id"?: string; "error"?: string; "sent_at"?: string; "opened_at"?: string; "clicked_at"?: string; "delivered_at"?: string; "failed_at"?: string; "segments"?: number; "cost"?: number; "metadata"?: string; "team_id"?: number; "campaign_variant_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/campaign-sends", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/campaign-sends/{id}
   */
  getCampaignSendsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "campaign_id": number; "subscriber_id"?: number; "email_list_id"?: number; "status": "queued" | "deferred" | "sending" | "sent" | "delivered" | "failed" | "undelivered" | "bounced" | "complained" | "suppressed" | "cancelled"; "channel": "email" | "sms" | "push"; "recipient": string; "idempotency_key": string; "provider_message_id"?: string; "error"?: string; "sent_at"?: string; "opened_at"?: string; "clicked_at"?: string; "delivered_at"?: string; "failed_at"?: string; "segments"?: number; "cost"?: number; "metadata"?: string; "team_id"?: number; "campaign_variant_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/campaign-sends/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/campaign-variants
   */
  getCampaignVariants(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name": string; "subject"?: string; "content": string; "allocation": number; "sent_count": number; "open_count": number; "click_count": number; "conversion_count": number; "is_winner": boolean; "team_id"?: number; "campaign_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/campaign-variants", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/campaign-variants
   */
  postCampaignVariants(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "subject"?: string; "content": string; "allocation": number; "sent_count": number; "open_count": number; "click_count": number; "conversion_count": number; "is_winner": boolean; "team_id"?: number; "campaign_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/campaign-variants", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/campaign-variants/bulk-delete
   */
  postCampaignVariantsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/campaign-variants/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/campaign-variants/{id}
   */
  getCampaignVariantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "subject"?: string; "content": string; "allocation": number; "sent_count": number; "open_count": number; "click_count": number; "conversion_count": number; "is_winner": boolean; "team_id"?: number; "campaign_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/campaign-variants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/campaign-variants/{id}
   */
  putCampaignVariantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "subject"?: string; "content": string; "allocation": number; "sent_count": number; "open_count": number; "click_count": number; "conversion_count": number; "is_winner": boolean; "team_id"?: number; "campaign_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/campaign-variants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/campaign-variants/{id}
   */
  deleteCampaignVariantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "subject"?: string; "content": string; "allocation": number; "sent_count": number; "open_count": number; "click_count": number; "conversion_count": number; "is_winner": boolean; "team_id"?: number; "campaign_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/campaign-variants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/campaign-variants/{id}
   */
  patchCampaignVariantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "subject"?: string; "content": string; "allocation": number; "sent_count": number; "open_count": number; "click_count": number; "conversion_count": number; "is_winner": boolean; "team_id"?: number; "campaign_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/campaign-variants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/campaigns
   */
  getCampaigns(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name": string; "description"?: string; "type": "email" | "sms" | "push" | "social" | "multi-channel"; "status": "draft" | "scheduled" | "sending" | "sent" | "paused" | "cancelled" | "failed" | "active" | "completed" | "archived"; "subject"?: string; "template"?: string; "text"?: string; "content"?: string; "channel_settings"?: string; "segment_definition"?: string; "from_name"?: string; "from_address"?: string; "reply_to"?: string; "timezone": string; "recurrence"?: string; "experiment_metric"?: "open_rate" | "click_rate" | "conversion_rate"; "email_list_id"?: number; "scheduled_at"?: string; "sent_at"?: string; "audience_size"?: number; "sent_count"?: number; "open_rate"?: number; "click_rate"?: number; "conversion_rate"?: number; "budget"?: number; "spent"?: number; "currency": string; "start_date"?: string; "end_date"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/campaigns", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/campaigns
   */
  postCampaigns(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "description"?: string; "type": "email" | "sms" | "push" | "social" | "multi-channel"; "status": "draft" | "scheduled" | "sending" | "sent" | "paused" | "cancelled" | "failed" | "active" | "completed" | "archived"; "subject"?: string; "template"?: string; "text"?: string; "content"?: string; "channel_settings"?: string; "segment_definition"?: string; "from_name"?: string; "from_address"?: string; "reply_to"?: string; "timezone": string; "recurrence"?: string; "experiment_metric"?: "open_rate" | "click_rate" | "conversion_rate"; "email_list_id"?: number; "scheduled_at"?: string; "sent_at"?: string; "audience_size"?: number; "sent_count"?: number; "open_rate"?: number; "click_rate"?: number; "conversion_rate"?: number; "budget"?: number; "spent"?: number; "currency": string; "start_date"?: string; "end_date"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/campaigns", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/campaigns/bulk-delete
   */
  postCampaignsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/campaigns/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/campaigns/progress
   */
  getCampaignsProgress(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/campaigns/progress", {}, [], null, "application/json", [], options)
  },

  /**
   * PUT /api/campaigns/progress
   */
  putCampaignsProgress(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "PUT", "/api/campaigns/progress", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/campaigns/{id}
   */
  getCampaignsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "description"?: string; "type": "email" | "sms" | "push" | "social" | "multi-channel"; "status": "draft" | "scheduled" | "sending" | "sent" | "paused" | "cancelled" | "failed" | "active" | "completed" | "archived"; "subject"?: string; "template"?: string; "text"?: string; "content"?: string; "channel_settings"?: string; "segment_definition"?: string; "from_name"?: string; "from_address"?: string; "reply_to"?: string; "timezone": string; "recurrence"?: string; "experiment_metric"?: "open_rate" | "click_rate" | "conversion_rate"; "email_list_id"?: number; "scheduled_at"?: string; "sent_at"?: string; "audience_size"?: number; "sent_count"?: number; "open_rate"?: number; "click_rate"?: number; "conversion_rate"?: number; "budget"?: number; "spent"?: number; "currency": string; "start_date"?: string; "end_date"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/campaigns/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/campaigns/{id}
   */
  putCampaignsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "description"?: string; "type": "email" | "sms" | "push" | "social" | "multi-channel"; "status": "draft" | "scheduled" | "sending" | "sent" | "paused" | "cancelled" | "failed" | "active" | "completed" | "archived"; "subject"?: string; "template"?: string; "text"?: string; "content"?: string; "channel_settings"?: string; "segment_definition"?: string; "from_name"?: string; "from_address"?: string; "reply_to"?: string; "timezone": string; "recurrence"?: string; "experiment_metric"?: "open_rate" | "click_rate" | "conversion_rate"; "email_list_id"?: number; "scheduled_at"?: string; "sent_at"?: string; "audience_size"?: number; "sent_count"?: number; "open_rate"?: number; "click_rate"?: number; "conversion_rate"?: number; "budget"?: number; "spent"?: number; "currency": string; "start_date"?: string; "end_date"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/campaigns/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/campaigns/{id}
   */
  deleteCampaignsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "description"?: string; "type": "email" | "sms" | "push" | "social" | "multi-channel"; "status": "draft" | "scheduled" | "sending" | "sent" | "paused" | "cancelled" | "failed" | "active" | "completed" | "archived"; "subject"?: string; "template"?: string; "text"?: string; "content"?: string; "channel_settings"?: string; "segment_definition"?: string; "from_name"?: string; "from_address"?: string; "reply_to"?: string; "timezone": string; "recurrence"?: string; "experiment_metric"?: "open_rate" | "click_rate" | "conversion_rate"; "email_list_id"?: number; "scheduled_at"?: string; "sent_at"?: string; "audience_size"?: number; "sent_count"?: number; "open_rate"?: number; "click_rate"?: number; "conversion_rate"?: number; "budget"?: number; "spent"?: number; "currency": string; "start_date"?: string; "end_date"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/campaigns/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/campaigns/{id}
   */
  patchCampaignsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "description"?: string; "type": "email" | "sms" | "push" | "social" | "multi-channel"; "status": "draft" | "scheduled" | "sending" | "sent" | "paused" | "cancelled" | "failed" | "active" | "completed" | "archived"; "subject"?: string; "template"?: string; "text"?: string; "content"?: string; "channel_settings"?: string; "segment_definition"?: string; "from_name"?: string; "from_address"?: string; "reply_to"?: string; "timezone": string; "recurrence"?: string; "experiment_metric"?: "open_rate" | "click_rate" | "conversion_rate"; "email_list_id"?: number; "scheduled_at"?: string; "sent_at"?: string; "audience_size"?: number; "sent_count"?: number; "open_rate"?: number; "click_rate"?: number; "conversion_rate"?: number; "budget"?: number; "spent"?: number; "currency": string; "start_date"?: string; "end_date"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/campaigns/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/card-comments
   */
  getCardComments(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "card_id"?: number; "user_id"?: number; "body"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/card-comments", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/card-comments
   */
  postCardComments(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "card_id"?: number; "user_id"?: number; "body"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/card-comments", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/card-comments/bulk-delete
   */
  postCardCommentsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/card-comments/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/card-comments/{id}
   */
  getCardCommentsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "card_id"?: number; "user_id"?: number; "body"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/card-comments/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/card-comments/{id}
   */
  putCardCommentsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "card_id"?: number; "user_id"?: number; "body"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/card-comments/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/card-comments/{id}
   */
  deleteCardCommentsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "card_id"?: number; "user_id"?: number; "body"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/card-comments/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/card-comments/{id}
   */
  patchCardCommentsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "card_id"?: number; "user_id"?: number; "body"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/card-comments/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/cards
   */
  getCards(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "column_id"?: number; "board_id"?: number; "title"?: string; "description"?: string; "position"?: number; "created_by_user_id"?: number; "due_date"?: string; "archived"?: boolean; "board_column_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/cards", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/cards
   */
  postCards(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "column_id"?: number; "board_id"?: number; "title"?: string; "description"?: string; "position"?: number; "created_by_user_id"?: number; "due_date"?: string; "archived"?: boolean; "board_column_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/cards", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/cards/bulk-delete
   */
  postCardsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/cards/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/cards/{id}
   */
  getCardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "column_id"?: number; "board_id"?: number; "title"?: string; "description"?: string; "position"?: number; "created_by_user_id"?: number; "due_date"?: string; "archived"?: boolean; "board_column_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/cards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/cards/{id}
   */
  putCardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "column_id"?: number; "board_id"?: number; "title"?: string; "description"?: string; "position"?: number; "created_by_user_id"?: number; "due_date"?: string; "archived"?: boolean; "board_column_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/cards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/cards/{id}
   */
  deleteCardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "column_id"?: number; "board_id"?: number; "title"?: string; "description"?: string; "position"?: number; "created_by_user_id"?: number; "due_date"?: string; "archived"?: boolean; "board_column_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/cards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/cards/{id}
   */
  patchCardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "column_id"?: number; "board_id"?: number; "title"?: string; "description"?: string; "position"?: number; "created_by_user_id"?: number; "due_date"?: string; "archived"?: boolean; "board_column_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/cards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/cart-items
   */
  getCartItems(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "quantity"?: number; "unit_price"?: number; "total_price"?: number; "tax_rate"?: number; "tax_amount"?: number; "discount_percentage"?: number; "discount_amount"?: number; "product_name"?: string; "product_sku"?: string; "product_image"?: string; "notes"?: string; "cart_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/cart-items", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/cart-items
   */
  postCartItems(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "quantity"?: number; "unit_price"?: number; "total_price"?: number; "tax_rate"?: number; "tax_amount"?: number; "discount_percentage"?: number; "discount_amount"?: number; "product_name"?: string; "product_sku"?: string; "product_image"?: string; "notes"?: string; "cart_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/cart-items", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/cart-items/bulk-delete
   */
  postCartItemsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/cart-items/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/cart-items/{id}
   */
  getCartItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "quantity"?: number; "unit_price"?: number; "total_price"?: number; "tax_rate"?: number; "tax_amount"?: number; "discount_percentage"?: number; "discount_amount"?: number; "product_name"?: string; "product_sku"?: string; "product_image"?: string; "notes"?: string; "cart_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/cart-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/cart-items/{id}
   */
  putCartItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "quantity"?: number; "unit_price"?: number; "total_price"?: number; "tax_rate"?: number; "tax_amount"?: number; "discount_percentage"?: number; "discount_amount"?: number; "product_name"?: string; "product_sku"?: string; "product_image"?: string; "notes"?: string; "cart_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/cart-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/cart-items/{id}
   */
  deleteCartItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "quantity"?: number; "unit_price"?: number; "total_price"?: number; "tax_rate"?: number; "tax_amount"?: number; "discount_percentage"?: number; "discount_amount"?: number; "product_name"?: string; "product_sku"?: string; "product_image"?: string; "notes"?: string; "cart_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/cart-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/cart-items/{id}
   */
  patchCartItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "quantity"?: number; "unit_price"?: number; "total_price"?: number; "tax_rate"?: number; "tax_amount"?: number; "discount_percentage"?: number; "discount_amount"?: number; "product_name"?: string; "product_sku"?: string; "product_image"?: string; "notes"?: string; "cart_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/cart-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/carts
   */
  getCarts(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "status"?: "active" | "abandoned" | "converted" | "expired"; "total_items"?: number; "subtotal"?: number; "tax_amount"?: number; "discount_amount"?: number; "total"?: number; "expires_at"?: string; "currency"?: string; "notes"?: string; "applied_coupon_id"?: string; "checkout_step"?: "cart" | "shipping" | "payment" | "placed"; "email"?: string; "shipping_name"?: string; "shipping_address"?: string; "shipping_city"?: string; "shipping_state"?: string; "shipping_zip"?: string; "discount_code"?: string; "customer_id"?: number; "coupon_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/carts", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/carts/{id}
   */
  getCartsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "status"?: "active" | "abandoned" | "converted" | "expired"; "total_items"?: number; "subtotal"?: number; "tax_amount"?: number; "discount_amount"?: number; "total"?: number; "expires_at"?: string; "currency"?: string; "notes"?: string; "applied_coupon_id"?: string; "checkout_step"?: "cart" | "shipping" | "payment" | "placed"; "email"?: string; "shipping_name"?: string; "shipping_address"?: string; "shipping_city"?: string; "shipping_state"?: string; "shipping_zip"?: string; "discount_code"?: string; "customer_id"?: number; "coupon_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/carts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/comments
   */
  getComments(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "author_name": string; "author_email": string; "content": string; "body"?: string; "post_title"?: string; "status": "pending" | "approved" | "spam" | "trash"; "ip_address"?: string; "user_agent"?: string; "is_approved"?: boolean; "post_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/comments", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/comments
   */
  postComments(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "author_name": string; "author_email": string; "content": string; "body"?: string; "post_title"?: string; "status": "pending" | "approved" | "spam" | "trash"; "ip_address"?: string; "user_agent"?: string; "is_approved"?: boolean; "post_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/comments", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/comments/bulk-delete
   */
  postCommentsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/comments/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/comments/{id}
   */
  getCommentsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "author_name": string; "author_email": string; "content": string; "body"?: string; "post_title"?: string; "status": "pending" | "approved" | "spam" | "trash"; "ip_address"?: string; "user_agent"?: string; "is_approved"?: boolean; "post_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/comments/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/comments/{id}
   */
  putCommentsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "author_name": string; "author_email": string; "content": string; "body"?: string; "post_title"?: string; "status": "pending" | "approved" | "spam" | "trash"; "ip_address"?: string; "user_agent"?: string; "is_approved"?: boolean; "post_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/comments/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/comments/{id}
   */
  deleteCommentsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "author_name": string; "author_email": string; "content": string; "body"?: string; "post_title"?: string; "status": "pending" | "approved" | "spam" | "trash"; "ip_address"?: string; "user_agent"?: string; "is_approved"?: boolean; "post_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/comments/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/comments/{id}
   */
  patchCommentsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "author_name": string; "author_email": string; "content": string; "body"?: string; "post_title"?: string; "status": "pending" | "approved" | "spam" | "trash"; "ip_address"?: string; "user_agent"?: string; "is_approved"?: boolean; "post_id"?: number; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/comments/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/communication-suppressions
   */
  getCommunicationSuppressions(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "recipient": string; "channel": "email" | "sms" | "push"; "reason": "unsubscribe" | "bounce" | "complaint" | "carrier" | "manual" | "legal"; "source": string; "suppressed_at": string; "lifted_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/communication-suppressions", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/communication-suppressions
   */
  postCommunicationSuppressions(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "recipient": string; "channel": "email" | "sms" | "push"; "reason": "unsubscribe" | "bounce" | "complaint" | "carrier" | "manual" | "legal"; "source": string; "suppressed_at": string; "lifted_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/communication-suppressions", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/communication-suppressions/bulk-delete
   */
  postCommunicationSuppressionsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/communication-suppressions/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/communication-suppressions/{id}
   */
  getCommunicationSuppressionsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "recipient": string; "channel": "email" | "sms" | "push"; "reason": "unsubscribe" | "bounce" | "complaint" | "carrier" | "manual" | "legal"; "source": string; "suppressed_at": string; "lifted_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/communication-suppressions/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/communication-suppressions/{id}
   */
  deleteCommunicationSuppressionsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "recipient": string; "channel": "email" | "sms" | "push"; "reason": "unsubscribe" | "bounce" | "complaint" | "carrier" | "manual" | "legal"; "source": string; "suppressed_at": string; "lifted_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/communication-suppressions/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/consent-events
   */
  getConsentEvents(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "recipient": string; "channel": "email" | "sms" | "push"; "action": "requested" | "granted" | "revoked" | "confirmed" | "suppressed"; "purpose": string; "source": string; "jurisdiction"?: string; "policy_version": string; "idempotency_key"?: string; "proof"?: string; "ip_address"?: string; "occurred_at": string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/consent-events", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/consent-events/{id}
   */
  getConsentEventsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "recipient": string; "channel": "email" | "sms" | "push"; "action": "requested" | "granted" | "revoked" | "confirmed" | "suppressed"; "purpose": string; "source": string; "jurisdiction"?: string; "policy_version": string; "idempotency_key"?: string; "proof"?: string; "ip_address"?: string; "occurred_at": string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/consent-events/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/coupons
   */
  getCoupons(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "code"?: string; "description"?: string; "status"?: "Active" | "Scheduled" | "Expired"; "is_active"?: boolean; "discount_type"?: "fixed_amount" | "percentage"; "discount_value"?: number; "min_order_amount"?: number; "max_discount_amount"?: number; "free_product_id"?: string; "usage_limit"?: number; "usage_count"?: number; "start_date"?: string; "end_date"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/coupons", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/coupons
   */
  postCoupons(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "code"?: string; "description"?: string; "status"?: "Active" | "Scheduled" | "Expired"; "is_active"?: boolean; "discount_type"?: "fixed_amount" | "percentage"; "discount_value"?: number; "min_order_amount"?: number; "max_discount_amount"?: number; "free_product_id"?: string; "usage_limit"?: number; "usage_count"?: number; "start_date"?: string; "end_date"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/coupons", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/coupons/bulk-delete
   */
  postCouponsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/coupons/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/coupons/{id}
   */
  getCouponsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "code"?: string; "description"?: string; "status"?: "Active" | "Scheduled" | "Expired"; "is_active"?: boolean; "discount_type"?: "fixed_amount" | "percentage"; "discount_value"?: number; "min_order_amount"?: number; "max_discount_amount"?: number; "free_product_id"?: string; "usage_limit"?: number; "usage_count"?: number; "start_date"?: string; "end_date"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/coupons/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/coupons/{id}
   */
  putCouponsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "code"?: string; "description"?: string; "status"?: "Active" | "Scheduled" | "Expired"; "is_active"?: boolean; "discount_type"?: "fixed_amount" | "percentage"; "discount_value"?: number; "min_order_amount"?: number; "max_discount_amount"?: number; "free_product_id"?: string; "usage_limit"?: number; "usage_count"?: number; "start_date"?: string; "end_date"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/coupons/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/coupons/{id}
   */
  deleteCouponsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "code"?: string; "description"?: string; "status"?: "Active" | "Scheduled" | "Expired"; "is_active"?: boolean; "discount_type"?: "fixed_amount" | "percentage"; "discount_value"?: number; "min_order_amount"?: number; "max_discount_amount"?: number; "free_product_id"?: string; "usage_limit"?: number; "usage_count"?: number; "start_date"?: string; "end_date"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/coupons/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/coupons/{id}
   */
  patchCouponsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "code"?: string; "description"?: string; "status"?: "Active" | "Scheduled" | "Expired"; "is_active"?: boolean; "discount_type"?: "fixed_amount" | "percentage"; "discount_value"?: number; "min_order_amount"?: number; "max_discount_amount"?: number; "free_product_id"?: string; "usage_limit"?: number; "usage_count"?: number; "start_date"?: string; "end_date"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/coupons/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/couriers
   */
  getCouriers(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "phone"?: string; "vehicle_number"?: string; "license"?: string; "status"?: "active" | "on_delivery" | "on_break" | "offline"; "latitude"?: number; "longitude"?: number; "heading"?: number; "speed"?: number; "last_ping_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/couriers", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/couriers
   */
  postCouriers(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "phone"?: string; "vehicle_number"?: string; "license"?: string; "status"?: "active" | "on_delivery" | "on_break" | "offline"; "latitude"?: number; "longitude"?: number; "heading"?: number; "speed"?: number; "last_ping_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/couriers", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/couriers/bulk-delete
   */
  postCouriersBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/couriers/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/couriers/{id}
   */
  getCouriersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "phone"?: string; "vehicle_number"?: string; "license"?: string; "status"?: "active" | "on_delivery" | "on_break" | "offline"; "latitude"?: number; "longitude"?: number; "heading"?: number; "speed"?: number; "last_ping_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/couriers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/couriers/{id}
   */
  putCouriersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "phone"?: string; "vehicle_number"?: string; "license"?: string; "status"?: "active" | "on_delivery" | "on_break" | "offline"; "latitude"?: number; "longitude"?: number; "heading"?: number; "speed"?: number; "last_ping_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/couriers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/couriers/{id}
   */
  deleteCouriersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "phone"?: string; "vehicle_number"?: string; "license"?: string; "status"?: "active" | "on_delivery" | "on_break" | "offline"; "latitude"?: number; "longitude"?: number; "heading"?: number; "speed"?: number; "last_ping_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/couriers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/couriers/{id}
   */
  patchCouriersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "phone"?: string; "vehicle_number"?: string; "license"?: string; "status"?: "active" | "on_delivery" | "on_break" | "offline"; "latitude"?: number; "longitude"?: number; "heading"?: number; "speed"?: number; "last_ping_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/couriers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/customers
   */
  getCustomers(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "total_spent"?: number; "last_order"?: string; "status"?: "Active" | "Inactive"; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/customers", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/customers
   */
  postCustomers(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "total_spent"?: number; "last_order"?: string; "status"?: "Active" | "Inactive"; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/customers", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/customers/bulk-delete
   */
  postCustomersBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/customers/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/customers/{id}
   */
  getCustomersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "total_spent"?: number; "last_order"?: string; "status"?: "Active" | "Inactive"; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/customers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/customers/{id}
   */
  putCustomersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "total_spent"?: number; "last_order"?: string; "status"?: "Active" | "Inactive"; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/customers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/customers/{id}
   */
  deleteCustomersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "total_spent"?: number; "last_order"?: string; "status"?: "Active" | "Inactive"; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/customers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/customers/{id}
   */
  patchCustomersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "total_spent"?: number; "last_order"?: string; "status"?: "Active" | "Inactive"; "avatar"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/customers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/delivery-routes
   */
  getDeliveryRoutes(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "courier"?: string; "vehicle"?: string; "stops"?: number; "delivery_time"?: number; "total_distance"?: number; "last_active"?: number; "status"?: "planned" | "active" | "completed" | "cancelled"; "started_at"?: string; "completed_at"?: string; "courier_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/delivery-routes", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/delivery-routes
   */
  postDeliveryRoutes(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "courier"?: string; "vehicle"?: string; "stops"?: number; "delivery_time"?: number; "total_distance"?: number; "last_active"?: number; "status"?: "planned" | "active" | "completed" | "cancelled"; "started_at"?: string; "completed_at"?: string; "courier_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/delivery-routes", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/delivery-routes/bulk-delete
   */
  postDeliveryRoutesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/delivery-routes/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/delivery-routes/{id}
   */
  getDeliveryRoutesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "courier"?: string; "vehicle"?: string; "stops"?: number; "delivery_time"?: number; "total_distance"?: number; "last_active"?: number; "status"?: "planned" | "active" | "completed" | "cancelled"; "started_at"?: string; "completed_at"?: string; "courier_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/delivery-routes/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/delivery-routes/{id}
   */
  putDeliveryRoutesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "courier"?: string; "vehicle"?: string; "stops"?: number; "delivery_time"?: number; "total_distance"?: number; "last_active"?: number; "status"?: "planned" | "active" | "completed" | "cancelled"; "started_at"?: string; "completed_at"?: string; "courier_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/delivery-routes/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/delivery-routes/{id}
   */
  deleteDeliveryRoutesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "courier"?: string; "vehicle"?: string; "stops"?: number; "delivery_time"?: number; "total_distance"?: number; "last_active"?: number; "status"?: "planned" | "active" | "completed" | "cancelled"; "started_at"?: string; "completed_at"?: string; "courier_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/delivery-routes/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/delivery-routes/{id}
   */
  patchDeliveryRoutesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "courier"?: string; "vehicle"?: string; "stops"?: number; "delivery_time"?: number; "total_distance"?: number; "last_active"?: number; "status"?: "planned" | "active" | "completed" | "cancelled"; "started_at"?: string; "completed_at"?: string; "courier_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/delivery-routes/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/delivery-stops
   */
  getDeliveryStops(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "sequence": number; "status": "pending" | "en_route" | "arrived" | "completed" | "failed" | "skipped"; "address": string; "latitude"?: number; "longitude"?: number; "recipient_name"?: string; "recipient_phone"?: string; "eta_at"?: string; "notified_nearby_at"?: string; "arrived_at"?: string; "completed_at"?: string; "notes"?: string; "type": "pickup" | "dropoff"; "delivery_route_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/delivery-stops", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/delivery-stops
   */
  postDeliveryStops(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "sequence": number; "status": "pending" | "en_route" | "arrived" | "completed" | "failed" | "skipped"; "address": string; "latitude"?: number; "longitude"?: number; "recipient_name"?: string; "recipient_phone"?: string; "eta_at"?: string; "notified_nearby_at"?: string; "arrived_at"?: string; "completed_at"?: string; "notes"?: string; "type": "pickup" | "dropoff"; "delivery_route_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/delivery-stops", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/delivery-stops/bulk-delete
   */
  postDeliveryStopsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/delivery-stops/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/delivery-stops/{id}
   */
  getDeliveryStopsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "sequence": number; "status": "pending" | "en_route" | "arrived" | "completed" | "failed" | "skipped"; "address": string; "latitude"?: number; "longitude"?: number; "recipient_name"?: string; "recipient_phone"?: string; "eta_at"?: string; "notified_nearby_at"?: string; "arrived_at"?: string; "completed_at"?: string; "notes"?: string; "type": "pickup" | "dropoff"; "delivery_route_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/delivery-stops/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/delivery-stops/{id}
   */
  putDeliveryStopsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "sequence": number; "status": "pending" | "en_route" | "arrived" | "completed" | "failed" | "skipped"; "address": string; "latitude"?: number; "longitude"?: number; "recipient_name"?: string; "recipient_phone"?: string; "eta_at"?: string; "notified_nearby_at"?: string; "arrived_at"?: string; "completed_at"?: string; "notes"?: string; "type": "pickup" | "dropoff"; "delivery_route_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/delivery-stops/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/delivery-stops/{id}
   */
  deleteDeliveryStopsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "sequence": number; "status": "pending" | "en_route" | "arrived" | "completed" | "failed" | "skipped"; "address": string; "latitude"?: number; "longitude"?: number; "recipient_name"?: string; "recipient_phone"?: string; "eta_at"?: string; "notified_nearby_at"?: string; "arrived_at"?: string; "completed_at"?: string; "notes"?: string; "type": "pickup" | "dropoff"; "delivery_route_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/delivery-stops/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/delivery-stops/{id}
   */
  patchDeliveryStopsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "sequence": number; "status": "pending" | "en_route" | "arrived" | "completed" | "failed" | "skipped"; "address": string; "latitude"?: number; "longitude"?: number; "recipient_name"?: string; "recipient_phone"?: string; "eta_at"?: string; "notified_nearby_at"?: string; "arrived_at"?: string; "completed_at"?: string; "notes"?: string; "type": "pickup" | "dropoff"; "delivery_route_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/delivery-stops/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/deployments
   */
  getDeployments(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "commit_hash"?: string; "commit_message"?: string; "branch"?: string; "status"?: string; "environment"?: string; "duration"?: number; "author"?: string; "url"?: string; "error_log"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/deployments", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/deployments/{id}
   */
  getDeploymentsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "commit_hash"?: string; "commit_message"?: string; "branch"?: string; "status"?: string; "environment"?: string; "duration"?: number; "author"?: string; "url"?: string; "error_log"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/deployments/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/digital-deliveries
   */
  getDigitalDeliveries(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "description"?: string; "download_limit"?: number; "expiry_days"?: number; "requires_login"?: boolean; "automatic_delivery"?: boolean; "status"?: "active" | "inactive"; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/digital-deliveries", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/digital-deliveries
   */
  postDigitalDeliveries(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "download_limit"?: number; "expiry_days"?: number; "requires_login"?: boolean; "automatic_delivery"?: boolean; "status"?: "active" | "inactive"; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/digital-deliveries", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/digital-deliveries/bulk-delete
   */
  postDigitalDeliveriesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/digital-deliveries/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/digital-deliveries/{id}
   */
  getDigitalDeliveriesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "download_limit"?: number; "expiry_days"?: number; "requires_login"?: boolean; "automatic_delivery"?: boolean; "status"?: "active" | "inactive"; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/digital-deliveries/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/digital-deliveries/{id}
   */
  putDigitalDeliveriesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "download_limit"?: number; "expiry_days"?: number; "requires_login"?: boolean; "automatic_delivery"?: boolean; "status"?: "active" | "inactive"; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/digital-deliveries/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/digital-deliveries/{id}
   */
  deleteDigitalDeliveriesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "download_limit"?: number; "expiry_days"?: number; "requires_login"?: boolean; "automatic_delivery"?: boolean; "status"?: "active" | "inactive"; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/digital-deliveries/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/digital-deliveries/{id}
   */
  patchDigitalDeliveriesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "download_limit"?: number; "expiry_days"?: number; "requires_login"?: boolean; "automatic_delivery"?: boolean; "status"?: "active" | "inactive"; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/digital-deliveries/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/discounts
   */
  getDiscounts(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "title": string; "code"?: string; "type": "percentage" | "fixed_amount" | "buy_x_get_y" | "volume" | "free_shipping"; "value"?: number; "scope"?: "product" | "order"; "per_item"?: boolean; "target"?: string; "buy_quantity"?: number; "buy_target"?: string; "get_quantity"?: number; "get_target"?: string; "get_percent"?: number; "max_applications"?: number; "tiers"?: string; "max_shipping"?: number; "minimum_subtotal"?: number; "minimum_quantity"?: number; "max_amount"?: number; "combines_with_product"?: boolean; "combines_with_order"?: boolean; "combines_with_shipping"?: boolean; "usage_limit"?: number; "usage_count"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/discounts", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/discounts
   */
  postDiscounts(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "code"?: string; "type": "percentage" | "fixed_amount" | "buy_x_get_y" | "volume" | "free_shipping"; "value"?: number; "scope"?: "product" | "order"; "per_item"?: boolean; "target"?: string; "buy_quantity"?: number; "buy_target"?: string; "get_quantity"?: number; "get_target"?: string; "get_percent"?: number; "max_applications"?: number; "tiers"?: string; "max_shipping"?: number; "minimum_subtotal"?: number; "minimum_quantity"?: number; "max_amount"?: number; "combines_with_product"?: boolean; "combines_with_order"?: boolean; "combines_with_shipping"?: boolean; "usage_limit"?: number; "usage_count"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/discounts", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/discounts/bulk-delete
   */
  postDiscountsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/discounts/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/discounts/{id}
   */
  getDiscountsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "code"?: string; "type": "percentage" | "fixed_amount" | "buy_x_get_y" | "volume" | "free_shipping"; "value"?: number; "scope"?: "product" | "order"; "per_item"?: boolean; "target"?: string; "buy_quantity"?: number; "buy_target"?: string; "get_quantity"?: number; "get_target"?: string; "get_percent"?: number; "max_applications"?: number; "tiers"?: string; "max_shipping"?: number; "minimum_subtotal"?: number; "minimum_quantity"?: number; "max_amount"?: number; "combines_with_product"?: boolean; "combines_with_order"?: boolean; "combines_with_shipping"?: boolean; "usage_limit"?: number; "usage_count"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/discounts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/discounts/{id}
   */
  putDiscountsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "code"?: string; "type": "percentage" | "fixed_amount" | "buy_x_get_y" | "volume" | "free_shipping"; "value"?: number; "scope"?: "product" | "order"; "per_item"?: boolean; "target"?: string; "buy_quantity"?: number; "buy_target"?: string; "get_quantity"?: number; "get_target"?: string; "get_percent"?: number; "max_applications"?: number; "tiers"?: string; "max_shipping"?: number; "minimum_subtotal"?: number; "minimum_quantity"?: number; "max_amount"?: number; "combines_with_product"?: boolean; "combines_with_order"?: boolean; "combines_with_shipping"?: boolean; "usage_limit"?: number; "usage_count"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/discounts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/discounts/{id}
   */
  deleteDiscountsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "code"?: string; "type": "percentage" | "fixed_amount" | "buy_x_get_y" | "volume" | "free_shipping"; "value"?: number; "scope"?: "product" | "order"; "per_item"?: boolean; "target"?: string; "buy_quantity"?: number; "buy_target"?: string; "get_quantity"?: number; "get_target"?: string; "get_percent"?: number; "max_applications"?: number; "tiers"?: string; "max_shipping"?: number; "minimum_subtotal"?: number; "minimum_quantity"?: number; "max_amount"?: number; "combines_with_product"?: boolean; "combines_with_order"?: boolean; "combines_with_shipping"?: boolean; "usage_limit"?: number; "usage_count"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/discounts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/discounts/{id}
   */
  patchDiscountsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "code"?: string; "type": "percentage" | "fixed_amount" | "buy_x_get_y" | "volume" | "free_shipping"; "value"?: number; "scope"?: "product" | "order"; "per_item"?: boolean; "target"?: string; "buy_quantity"?: number; "buy_target"?: string; "get_quantity"?: number; "get_target"?: string; "get_percent"?: number; "max_applications"?: number; "tiers"?: string; "max_shipping"?: number; "minimum_subtotal"?: number; "minimum_quantity"?: number; "max_amount"?: number; "combines_with_product"?: boolean; "combines_with_order"?: boolean; "combines_with_shipping"?: boolean; "usage_limit"?: number; "usage_count"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/discounts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/email-idempotency
   */
  getEmailIdempotency(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "message_id"?: string; "provider"?: string; "success": boolean; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/email-idempotency", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/email-idempotency/bulk-delete
   */
  postEmailIdempotencyBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/email-idempotency/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/email-idempotency/{id}
   */
  getEmailIdempotencyId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "message_id"?: string; "provider"?: string; "success": boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/email-idempotency/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/email-idempotency/{id}
   */
  deleteEmailIdempotencyId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "message_id"?: string; "provider"?: string; "success": boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/email-idempotency/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/email-list-subscribers
   */
  getEmailListSubscribers(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "email_list_id": number; "subscriber_id": number; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "subscribed_at"?: string; "unsubscribed_at"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/email-list-subscribers", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/email-list-subscribers/{id}
   */
  getEmailListSubscribersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "email_list_id": number; "subscriber_id": number; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "subscribed_at"?: string; "unsubscribed_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/email-list-subscribers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/email-lists
   */
  getEmailLists(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name": string; "slug"?: string; "description"?: string; "subscriber_count"?: number; "active_count"?: number; "unsubscribed_count"?: number; "bounced_count"?: number; "status": "active" | "inactive" | "archived"; "is_public"?: boolean; "double_opt_in"?: boolean; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/email-lists", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/email-lists
   */
  postEmailLists(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "slug"?: string; "description"?: string; "subscriber_count"?: number; "active_count"?: number; "unsubscribed_count"?: number; "bounced_count"?: number; "status": "active" | "inactive" | "archived"; "is_public"?: boolean; "double_opt_in"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/email-lists", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/email-lists/bulk-delete
   */
  postEmailListsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/email-lists/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/email-lists/{id}
   */
  getEmailListsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "slug"?: string; "description"?: string; "subscriber_count"?: number; "active_count"?: number; "unsubscribed_count"?: number; "bounced_count"?: number; "status": "active" | "inactive" | "archived"; "is_public"?: boolean; "double_opt_in"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/email-lists/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/email-lists/{id}
   */
  putEmailListsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "slug"?: string; "description"?: string; "subscriber_count"?: number; "active_count"?: number; "unsubscribed_count"?: number; "bounced_count"?: number; "status": "active" | "inactive" | "archived"; "is_public"?: boolean; "double_opt_in"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/email-lists/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/email-lists/{id}
   */
  deleteEmailListsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "slug"?: string; "description"?: string; "subscriber_count"?: number; "active_count"?: number; "unsubscribed_count"?: number; "bounced_count"?: number; "status": "active" | "inactive" | "archived"; "is_public"?: boolean; "double_opt_in"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/email-lists/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/email-lists/{id}
   */
  patchEmailListsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "slug"?: string; "description"?: string; "subscriber_count"?: number; "active_count"?: number; "unsubscribed_count"?: number; "bounced_count"?: number; "status": "active" | "inactive" | "archived"; "is_public"?: boolean; "double_opt_in"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/email-lists/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/email-suppressions
   */
  getEmailSuppressions(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "email": string; "type": "bounce" | "complaint" | "unsubscribe" | "manual"; "reason"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/email-suppressions", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/email-suppressions/bulk-delete
   */
  postEmailSuppressionsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/email-suppressions/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/email-suppressions/{id}
   */
  getEmailSuppressionsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "email": string; "type": "bounce" | "complaint" | "unsubscribe" | "manual"; "reason"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/email-suppressions/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/email-suppressions/{id}
   */
  deleteEmailSuppressionsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "email": string; "type": "bounce" | "complaint" | "unsubscribe" | "manual"; "reason"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/email-suppressions/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/email-webhook-events
   */
  getEmailWebhookEvents(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "provider": "mailgun" | "postmark" | "ses" | "sendgrid"; "processed_at": string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/email-webhook-events", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/email-webhook-events/bulk-delete
   */
  postEmailWebhookEventsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/email-webhook-events/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/email-webhook-events/{id}
   */
  getEmailWebhookEventsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "provider": "mailgun" | "postmark" | "ses" | "sendgrid"; "processed_at": string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/email-webhook-events/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/email-webhook-events/{id}
   */
  deleteEmailWebhookEventsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "provider": "mailgun" | "postmark" | "ses" | "sendgrid"; "processed_at": string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/email-webhook-events/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * email.confirm
   */
  emailConfirm(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/email/confirm", {}, [], null, "application/json", [], options)
  },

  /**
   * email.subscribe
   */
  emailSubscribe(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/email/subscribe", {}, [], null, "application/json", [], options)
  },

  /**
   * email.unsubscribe
   */
  emailUnsubscribe(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/email/unsubscribe", {}, [], null, "application/json", [], options)
  },

  /**
   * email.unsubscribe
   */
  emailUnsubscribePost(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/email/unsubscribe", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/form-fields
   */
  getFormFields(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "name": string; "label": string; "type": "text" | "textarea" | "email" | "phone" | "select" | "checkbox" | "radio" | "date" | "file" | "currency" | "section_break"; "required"?: boolean; "position"?: number; "width"?: "full" | "half"; "options"?: string; "conditions"?: string; "form_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/form-fields", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/form-fields
   */
  postFormFields(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "name": string; "label": string; "type": "text" | "textarea" | "email" | "phone" | "select" | "checkbox" | "radio" | "date" | "file" | "currency" | "section_break"; "required"?: boolean; "position"?: number; "width"?: "full" | "half"; "options"?: string; "conditions"?: string; "form_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/form-fields", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/form-fields/bulk-delete
   */
  postFormFieldsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/form-fields/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/form-fields/{id}
   */
  getFormFieldsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "name": string; "label": string; "type": "text" | "textarea" | "email" | "phone" | "select" | "checkbox" | "radio" | "date" | "file" | "currency" | "section_break"; "required"?: boolean; "position"?: number; "width"?: "full" | "half"; "options"?: string; "conditions"?: string; "form_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/form-fields/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/form-fields/{id}
   */
  putFormFieldsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "name": string; "label": string; "type": "text" | "textarea" | "email" | "phone" | "select" | "checkbox" | "radio" | "date" | "file" | "currency" | "section_break"; "required"?: boolean; "position"?: number; "width"?: "full" | "half"; "options"?: string; "conditions"?: string; "form_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/form-fields/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/form-fields/{id}
   */
  deleteFormFieldsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "name": string; "label": string; "type": "text" | "textarea" | "email" | "phone" | "select" | "checkbox" | "radio" | "date" | "file" | "currency" | "section_break"; "required"?: boolean; "position"?: number; "width"?: "full" | "half"; "options"?: string; "conditions"?: string; "form_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/form-fields/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/form-fields/{id}
   */
  patchFormFieldsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "name": string; "label": string; "type": "text" | "textarea" | "email" | "phone" | "select" | "checkbox" | "radio" | "date" | "file" | "currency" | "section_break"; "required"?: boolean; "position"?: number; "width"?: "full" | "half"; "options"?: string; "conditions"?: string; "form_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/form-fields/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/forms
   */
  getForms(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name": string; "handle": string; "status"?: "draft" | "active" | "closed"; "settings"?: string; "site_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/forms", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/forms
   */
  postForms(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "handle": string; "status"?: "draft" | "active" | "closed"; "settings"?: string; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/forms", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/forms/bulk-delete
   */
  postFormsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/forms/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/forms/{id}
   */
  getFormsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "handle": string; "status"?: "draft" | "active" | "closed"; "settings"?: string; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/forms/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/forms/{id}
   */
  putFormsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "handle": string; "status"?: "draft" | "active" | "closed"; "settings"?: string; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/forms/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/forms/{id}
   */
  deleteFormsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "handle": string; "status"?: "draft" | "active" | "closed"; "settings"?: string; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/forms/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/forms/{id}
   */
  patchFormsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "handle": string; "status"?: "draft" | "active" | "closed"; "settings"?: string; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/forms/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/gift-cards
   */
  getGiftCards(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "code"?: string; "initial_balance"?: number; "current_balance"?: number; "currency"?: string; "status"?: "ACTIVE" | "USED" | "EXPIRED" | "DEACTIVATED"; "purchaser_id"?: string; "recipient_email"?: string; "recipient_name"?: string; "personal_message"?: string; "is_digital"?: boolean; "is_reloadable"?: boolean; "is_active"?: boolean; "expiry_date"?: string; "last_used_date"?: string; "template_id"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/gift-cards", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/gift-cards/{id}
   */
  getGiftCardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "code"?: string; "initial_balance"?: number; "current_balance"?: number; "currency"?: string; "status"?: "ACTIVE" | "USED" | "EXPIRED" | "DEACTIVATED"; "purchaser_id"?: string; "recipient_email"?: string; "recipient_name"?: string; "personal_message"?: string; "is_digital"?: boolean; "is_reloadable"?: boolean; "is_active"?: boolean; "expiry_date"?: string; "last_used_date"?: string; "template_id"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/gift-cards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/hello
   */
  getHello(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/hello", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/highscores
   */
  getHighscores(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/highscores", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/highscores
   */
  postHighscores(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/highscores", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/highscores/{id}/replay
   */
  getHighscoresIdReplay(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/highscores/{id}/replay", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/labels
   */
  getLabels(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "board_id"?: number; "name"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/labels", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/labels
   */
  postLabels(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/labels", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/labels/bulk-delete
   */
  postLabelsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/labels/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/labels/{id}
   */
  getLabelsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/labels/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/labels/{id}
   */
  putLabelsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/labels/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/labels/{id}
   */
  deleteLabelsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/labels/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/labels/{id}
   */
  patchLabelsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "board_id"?: number; "name"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/labels/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/license-keys
   */
  getLicenseKeys(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "key"?: string; "template"?: "Standard License" | "Premium License" | "Enterprise License"; "expiry_date"?: string; "status"?: "active" | "inactive" | "unassigned" | "revoked" | "refunded"; "tier"?: "standard" | "lifetime" | "team"; "updates_until"?: string; "max_devices"?: number; "seats"?: number; "email"?: string; "purchase_reference"?: string; "payment_reference"?: string; "provider"?: string; "amount_paid"?: number; "amount_refunded"?: number; "currency"?: string; "revoked_at"?: string; "customer_id"?: number; "product_id"?: number; "order_id"?: number; "team_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/license-keys", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/license-keys/{id}
   */
  getLicenseKeysId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "key"?: string; "template"?: "Standard License" | "Premium License" | "Enterprise License"; "expiry_date"?: string; "status"?: "active" | "inactive" | "unassigned" | "revoked" | "refunded"; "tier"?: "standard" | "lifetime" | "team"; "updates_until"?: string; "max_devices"?: number; "seats"?: number; "email"?: string; "purchase_reference"?: string; "payment_reference"?: string; "provider"?: string; "amount_paid"?: number; "amount_refunded"?: number; "currency"?: string; "revoked_at"?: string; "customer_id"?: number; "product_id"?: number; "order_id"?: number; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/license-keys/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/logs
   */
  getLogs(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "timestamp"?: number; "type"?: "warning" | "error" | "info" | "success"; "source"?: "file" | "cli" | "system"; "message"?: string; "project"?: string; "stacktrace"?: string; "file"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/logs", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/logs/{id}
   */
  getLogsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "timestamp"?: number; "type"?: "warning" | "error" | "info" | "success"; "source"?: "file" | "cli" | "system"; "message"?: string; "project"?: string; "stacktrace"?: string; "file"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/logs/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/loyalty-points
   */
  getLoyaltyPoints(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "wallet_id"?: string; "points"?: number; "source"?: string; "source_reference_id"?: string; "description"?: string; "expiry_date"?: string; "is_used"?: boolean; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/loyalty-points", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/loyalty-points/{id}
   */
  getLoyaltyPointsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "wallet_id"?: string; "points"?: number; "source"?: string; "source_reference_id"?: string; "description"?: string; "expiry_date"?: string; "is_used"?: boolean; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/loyalty-points/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/loyalty-rewards
   */
  getLoyaltyRewards(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "description"?: string; "points_required"?: number; "reward_type"?: string; "discount_percentage"?: number; "free_product_id"?: string; "is_active"?: boolean; "expiry_days"?: number; "image_url"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/loyalty-rewards", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/loyalty-rewards
   */
  postLoyaltyRewards(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "points_required"?: number; "reward_type"?: string; "discount_percentage"?: number; "free_product_id"?: string; "is_active"?: boolean; "expiry_days"?: number; "image_url"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/loyalty-rewards", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/loyalty-rewards/bulk-delete
   */
  postLoyaltyRewardsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/loyalty-rewards/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/loyalty-rewards/{id}
   */
  getLoyaltyRewardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "points_required"?: number; "reward_type"?: string; "discount_percentage"?: number; "free_product_id"?: string; "is_active"?: boolean; "expiry_days"?: number; "image_url"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/loyalty-rewards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/loyalty-rewards/{id}
   */
  putLoyaltyRewardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "points_required"?: number; "reward_type"?: string; "discount_percentage"?: number; "free_product_id"?: string; "is_active"?: boolean; "expiry_days"?: number; "image_url"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/loyalty-rewards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/loyalty-rewards/{id}
   */
  deleteLoyaltyRewardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "points_required"?: number; "reward_type"?: string; "discount_percentage"?: number; "free_product_id"?: string; "is_active"?: boolean; "expiry_days"?: number; "image_url"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/loyalty-rewards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/loyalty-rewards/{id}
   */
  patchLoyaltyRewardsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "points_required"?: number; "reward_type"?: string; "discount_percentage"?: number; "free_product_id"?: string; "is_active"?: boolean; "expiry_days"?: number; "image_url"?: string; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/loyalty-rewards/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/mail-preferences
   */
  getMailPreferences(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "mailbox": string; "account_name": string; "signature"?: string; "display_density": "comfortable" | "default" | "compact"; "theme": "light" | "dark" | "system"; "language": "en" | "fr" | "de" | "es" | "ja"; "default_reply_behavior": "reply" | "replyAll"; "send_and_archive": boolean; "auto_advance": "newer" | "older" | "back"; "desktop_notifications": boolean; "notification_sound": "default" | "subtle" | "none"; "notification_preview": boolean; "filters": string; "blocked_senders": string; "labels": string; "load_remote_images": boolean; "show_external_content": boolean; "vacation_enabled": boolean; "vacation_start_date"?: string; "vacation_end_date"?: string; "vacation_subject"?: string; "vacation_message"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/mail-preferences", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/mail-preferences
   */
  postMailPreferences(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "mailbox": string; "account_name": string; "signature"?: string; "display_density": "comfortable" | "default" | "compact"; "theme": "light" | "dark" | "system"; "language": "en" | "fr" | "de" | "es" | "ja"; "default_reply_behavior": "reply" | "replyAll"; "send_and_archive": boolean; "auto_advance": "newer" | "older" | "back"; "desktop_notifications": boolean; "notification_sound": "default" | "subtle" | "none"; "notification_preview": boolean; "filters": string; "blocked_senders": string; "labels": string; "load_remote_images": boolean; "show_external_content": boolean; "vacation_enabled": boolean; "vacation_start_date"?: string; "vacation_end_date"?: string; "vacation_subject"?: string; "vacation_message"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/mail-preferences", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/mail-preferences/bulk-delete
   */
  postMailPreferencesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/mail-preferences/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/mail-preferences/{id}
   */
  getMailPreferencesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "mailbox": string; "account_name": string; "signature"?: string; "display_density": "comfortable" | "default" | "compact"; "theme": "light" | "dark" | "system"; "language": "en" | "fr" | "de" | "es" | "ja"; "default_reply_behavior": "reply" | "replyAll"; "send_and_archive": boolean; "auto_advance": "newer" | "older" | "back"; "desktop_notifications": boolean; "notification_sound": "default" | "subtle" | "none"; "notification_preview": boolean; "filters": string; "blocked_senders": string; "labels": string; "load_remote_images": boolean; "show_external_content": boolean; "vacation_enabled": boolean; "vacation_start_date"?: string; "vacation_end_date"?: string; "vacation_subject"?: string; "vacation_message"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/mail-preferences/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/mail-preferences/{id}
   */
  putMailPreferencesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "mailbox": string; "account_name": string; "signature"?: string; "display_density": "comfortable" | "default" | "compact"; "theme": "light" | "dark" | "system"; "language": "en" | "fr" | "de" | "es" | "ja"; "default_reply_behavior": "reply" | "replyAll"; "send_and_archive": boolean; "auto_advance": "newer" | "older" | "back"; "desktop_notifications": boolean; "notification_sound": "default" | "subtle" | "none"; "notification_preview": boolean; "filters": string; "blocked_senders": string; "labels": string; "load_remote_images": boolean; "show_external_content": boolean; "vacation_enabled": boolean; "vacation_start_date"?: string; "vacation_end_date"?: string; "vacation_subject"?: string; "vacation_message"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/mail-preferences/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/mail-preferences/{id}
   */
  deleteMailPreferencesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "mailbox": string; "account_name": string; "signature"?: string; "display_density": "comfortable" | "default" | "compact"; "theme": "light" | "dark" | "system"; "language": "en" | "fr" | "de" | "es" | "ja"; "default_reply_behavior": "reply" | "replyAll"; "send_and_archive": boolean; "auto_advance": "newer" | "older" | "back"; "desktop_notifications": boolean; "notification_sound": "default" | "subtle" | "none"; "notification_preview": boolean; "filters": string; "blocked_senders": string; "labels": string; "load_remote_images": boolean; "show_external_content": boolean; "vacation_enabled": boolean; "vacation_start_date"?: string; "vacation_end_date"?: string; "vacation_subject"?: string; "vacation_message"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/mail-preferences/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/mail-preferences/{id}
   */
  patchMailPreferencesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "mailbox": string; "account_name": string; "signature"?: string; "display_density": "comfortable" | "default" | "compact"; "theme": "light" | "dark" | "system"; "language": "en" | "fr" | "de" | "es" | "ja"; "default_reply_behavior": "reply" | "replyAll"; "send_and_archive": boolean; "auto_advance": "newer" | "older" | "back"; "desktop_notifications": boolean; "notification_sound": "default" | "subtle" | "none"; "notification_preview": boolean; "filters": string; "blocked_senders": string; "labels": string; "load_remote_images": boolean; "show_external_content": boolean; "vacation_enabled": boolean; "vacation_start_date"?: string; "vacation_end_date"?: string; "vacation_subject"?: string; "vacation_message"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/mail-preferences/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/menu-items
   */
  getMenuItems(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "label": string; "url"?: string; "target"?: "_self" | "_blank"; "parent_id"?: number; "position"?: number; "visibility"?: "public" | "auth"; "menu_id"?: number; "page_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/menu-items", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/menu-items
   */
  postMenuItems(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "label": string; "url"?: string; "target"?: "_self" | "_blank"; "parent_id"?: number; "position"?: number; "visibility"?: "public" | "auth"; "menu_id"?: number; "page_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/menu-items", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/menu-items/bulk-delete
   */
  postMenuItemsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/menu-items/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/menu-items/{id}
   */
  getMenuItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "label": string; "url"?: string; "target"?: "_self" | "_blank"; "parent_id"?: number; "position"?: number; "visibility"?: "public" | "auth"; "menu_id"?: number; "page_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/menu-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/menu-items/{id}
   */
  putMenuItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "label": string; "url"?: string; "target"?: "_self" | "_blank"; "parent_id"?: number; "position"?: number; "visibility"?: "public" | "auth"; "menu_id"?: number; "page_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/menu-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/menu-items/{id}
   */
  deleteMenuItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "label": string; "url"?: string; "target"?: "_self" | "_blank"; "parent_id"?: number; "position"?: number; "visibility"?: "public" | "auth"; "menu_id"?: number; "page_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/menu-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/menu-items/{id}
   */
  patchMenuItemsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "label": string; "url"?: string; "target"?: "_self" | "_blank"; "parent_id"?: number; "position"?: number; "visibility"?: "public" | "auth"; "menu_id"?: number; "page_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/menu-items/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/menus
   */
  getMenus(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "handle": string; "name": string; "site_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/menus", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/menus
   */
  postMenus(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "handle": string; "name": string; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/menus", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/menus/bulk-delete
   */
  postMenusBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/menus/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/menus/{id}
   */
  getMenusId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "handle": string; "name": string; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/menus/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/menus/{id}
   */
  putMenusId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "handle": string; "name": string; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/menus/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/menus/{id}
   */
  deleteMenusId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "handle": string; "name": string; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/menus/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/menus/{id}
   */
  patchMenusId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "handle": string; "name": string; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/menus/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/quickmatch
   */
  postMultiplayerQuickmatch(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/quickmatch", {}, [], null, "application/json", [], options)
  },

  /**
   * DELETE /api/multiplayer/quickmatch
   */
  deleteMultiplayerQuickmatch(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "DELETE", "/api/multiplayer/quickmatch", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/multiplayer/rooms
   */
  getMultiplayerRooms(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/multiplayer/rooms", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms
   */
  postMultiplayerRooms(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/restore
   */
  postMultiplayerRoomsRestore(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/restore", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/multiplayer/rooms/{code}
   */
  getMultiplayerRoomsCode(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/multiplayer/rooms/{code}", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/bots
   */
  postMultiplayerRoomsCodeBots(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/bots", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/bots/remove
   */
  postMultiplayerRoomsCodeBotsRemove(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/bots/remove", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/multiplayer/rooms/{code}/chat
   */
  getMultiplayerRoomsCodeChat(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/multiplayer/rooms/{code}/chat", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/chat
   */
  postMultiplayerRoomsCodeChat(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/chat", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/disconnect
   */
  postMultiplayerRoomsCodeDisconnect(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/disconnect", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/join
   */
  postMultiplayerRoomsCodeJoin(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/join", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/leave
   */
  postMultiplayerRoomsCodeLeave(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/leave", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/multiplayer/rooms/{code}/lobby-chat
   */
  getMultiplayerRoomsCodeLobbyChat(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/multiplayer/rooms/{code}/lobby-chat", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/lobby-chat
   */
  postMultiplayerRoomsCodeLobbyChat(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/lobby-chat", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/orders
   */
  postMultiplayerRoomsCodeOrders(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/orders", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/reconnect
   */
  postMultiplayerRoomsCodeReconnect(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/reconnect", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/rematch
   */
  postMultiplayerRoomsCodeRematch(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/rematch", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/multiplayer/rooms/{code}/save
   */
  getMultiplayerRoomsCodeSave(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/multiplayer/rooms/{code}/save", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/seat
   */
  postMultiplayerRoomsCodeSeat(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/seat", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/multiplayer/rooms/{code}/snapshot
   */
  getMultiplayerRoomsCodeSnapshot(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/multiplayer/rooms/{code}/snapshot", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/multiplayer/rooms/{code}/start
   */
  postMultiplayerRoomsCodeStart(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/multiplayer/rooms/{code}/start", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/multiplayer/rooms/{code}/stream
   */
  getMultiplayerRoomsCodeStream(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/multiplayer/rooms/{code}/stream", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/multiplayer/rooms/{code}/view
   */
  getMultiplayerRoomsCodeView(input: { "code": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/multiplayer/rooms/{code}/view", input ?? {}, [{"name":"code","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/multiplayer/rooms/{code}/watch/{player}
   */
  getMultiplayerRoomsCodeWatchPlayer(input: { "code": string; "player": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/multiplayer/rooms/{code}/watch/{player}", input ?? {}, [{"name":"code","in":"path","required":true},{"name":"player","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * newsletter.webhooks
   */
  newsletterWebhooks(input: { "provider": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/newsletter/webhooks/{provider}", input ?? {}, [{"name":"provider","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/notification-deliveries
   */
  getNotificationDeliveries(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "user_id"?: number; "channel": "email" | "sms" | "chat" | "database" | "push" | "broadcast"; "recipient": string; "subject"?: string; "body": string; "status": "pending" | "sent" | "delivered" | "failed"; "error"?: string; "metadata"?: string; "sent_at"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/notification-deliveries", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/notification-deliveries/bulk-delete
   */
  postNotificationDeliveriesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/notification-deliveries/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/notification-deliveries/{id}
   */
  getNotificationDeliveriesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "user_id"?: number; "channel": "email" | "sms" | "chat" | "database" | "push" | "broadcast"; "recipient": string; "subject"?: string; "body": string; "status": "pending" | "sent" | "delivered" | "failed"; "error"?: string; "metadata"?: string; "sent_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/notification-deliveries/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/notification-deliveries/{id}
   */
  deleteNotificationDeliveriesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "user_id"?: number; "channel": "email" | "sms" | "chat" | "database" | "push" | "broadcast"; "recipient": string; "subject"?: string; "body": string; "status": "pending" | "sent" | "delivered" | "failed"; "error"?: string; "metadata"?: string; "sent_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/notification-deliveries/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/notifications
   */
  getNotifications(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "type": string; "data": string; "read_at"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/notifications", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/notifications
   */
  postNotifications(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "type": string; "data": string; "read_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/notifications", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/notifications/bulk-delete
   */
  postNotificationsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/notifications/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/notifications/{id}
   */
  getNotificationsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "type": string; "data": string; "read_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/notifications/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/notifications/{id}
   */
  putNotificationsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "type": string; "data": string; "read_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/notifications/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/notifications/{id}
   */
  deleteNotificationsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "type": string; "data": string; "read_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/notifications/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/notifications/{id}
   */
  patchNotificationsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "type": string; "data": string; "read_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/notifications/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/orders
   */
  getOrders(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "status"?: string; "total_amount"?: number; "currency"?: string; "tax_amount"?: number; "discount_amount"?: number; "delivery_fee"?: number; "tip_amount"?: number; "order_type"?: string; "delivery_address"?: string; "special_instructions"?: string; "estimated_delivery_time"?: string; "delivery_latitude"?: number; "delivery_longitude"?: number; "applied_coupon_id"?: string; "customer_id"?: number; "coupon_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/orders", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/orders/{id}
   */
  getOrdersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "status"?: string; "total_amount"?: number; "currency"?: string; "tax_amount"?: number; "discount_amount"?: number; "delivery_fee"?: number; "tip_amount"?: number; "order_type"?: string; "delivery_address"?: string; "special_instructions"?: string; "estimated_delivery_time"?: string; "delivery_latitude"?: number; "delivery_longitude"?: number; "applied_coupon_id"?: string; "customer_id"?: number; "coupon_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/orders/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/pages
   */
  getPages(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "title": string; "slug"?: string; "path"?: string; "parent_id"?: number; "template": string; "blocks"?: string; "meta_description"?: string; "status"?: "draft" | "published" | "scheduled" | "archived"; "scheduled_at"?: string; "views"?: number; "published_at"?: string; "conversions"?: number; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/pages", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/pages
   */
  postPages(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "slug"?: string; "path"?: string; "parent_id"?: number; "template": string; "blocks"?: string; "meta_description"?: string; "status"?: "draft" | "published" | "scheduled" | "archived"; "scheduled_at"?: string; "views"?: number; "published_at"?: string; "conversions"?: number; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/pages", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/pages/bulk-delete
   */
  postPagesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/pages/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/pages/{id}
   */
  getPagesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "slug"?: string; "path"?: string; "parent_id"?: number; "template": string; "blocks"?: string; "meta_description"?: string; "status"?: "draft" | "published" | "scheduled" | "archived"; "scheduled_at"?: string; "views"?: number; "published_at"?: string; "conversions"?: number; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/pages/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/pages/{id}
   */
  putPagesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "slug"?: string; "path"?: string; "parent_id"?: number; "template": string; "blocks"?: string; "meta_description"?: string; "status"?: "draft" | "published" | "scheduled" | "archived"; "scheduled_at"?: string; "views"?: number; "published_at"?: string; "conversions"?: number; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/pages/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/pages/{id}
   */
  deletePagesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "slug"?: string; "path"?: string; "parent_id"?: number; "template": string; "blocks"?: string; "meta_description"?: string; "status"?: "draft" | "published" | "scheduled" | "archived"; "scheduled_at"?: string; "views"?: number; "published_at"?: string; "conversions"?: number; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/pages/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/pages/{id}
   */
  patchPagesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "slug"?: string; "path"?: string; "parent_id"?: number; "template": string; "blocks"?: string; "meta_description"?: string; "status"?: "draft" | "published" | "scheduled" | "archived"; "scheduled_at"?: string; "views"?: number; "published_at"?: string; "conversions"?: number; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/pages/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/payments
   */
  getPayments(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "amount"?: number; "method"?: "cash" | "creditCard" | "debitCard" | "paypal" | "applePay" | "googlePay" | "bankTransfer" | "giftCard"; "status"?: "pending" | "processing" | "completed" | "failed" | "refunded" | "partiallyRefunded" | "succeeded"; "currency"?: string; "reference_number"?: string; "card_last_four"?: string; "card_brand"?: string; "billing_email"?: string; "transaction_id"?: string; "payment_provider"?: string; "refund_amount"?: number; "notes"?: string; "failure_reason"?: string; "order_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/payments", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/payments/{id}
   */
  getPaymentsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "amount"?: number; "method"?: "cash" | "creditCard" | "debitCard" | "paypal" | "applePay" | "googlePay" | "bankTransfer" | "giftCard"; "status"?: "pending" | "processing" | "completed" | "failed" | "refunded" | "partiallyRefunded" | "succeeded"; "currency"?: string; "reference_number"?: string; "card_last_four"?: string; "card_brand"?: string; "billing_email"?: string; "transaction_id"?: string; "payment_provider"?: string; "refund_amount"?: number; "notes"?: string; "failure_reason"?: string; "order_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/payments/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/players
   */
  getPlayers(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/players", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/pledges
   */
  getPledges(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "donor_name"?: string; "donor_email"?: string; "amount"?: number; "level"?: string; "status"?: "pending" | "confirmed" | "cancelled"; "auction_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/pledges", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/pledges
   */
  postPledges(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "donor_name"?: string; "donor_email"?: string; "amount"?: number; "level"?: string; "status"?: "pending" | "confirmed" | "cancelled"; "auction_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/pledges", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/pledges/bulk-delete
   */
  postPledgesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/pledges/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/pledges/{id}
   */
  getPledgesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "donor_name"?: string; "donor_email"?: string; "amount"?: number; "level"?: string; "status"?: "pending" | "confirmed" | "cancelled"; "auction_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/pledges/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/pledges/{id}
   */
  putPledgesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "donor_name"?: string; "donor_email"?: string; "amount"?: number; "level"?: string; "status"?: "pending" | "confirmed" | "cancelled"; "auction_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/pledges/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/pledges/{id}
   */
  deletePledgesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "donor_name"?: string; "donor_email"?: string; "amount"?: number; "level"?: string; "status"?: "pending" | "confirmed" | "cancelled"; "auction_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/pledges/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/pledges/{id}
   */
  patchPledgesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "donor_name"?: string; "donor_email"?: string; "amount"?: number; "level"?: string; "status"?: "pending" | "confirmed" | "cancelled"; "auction_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/pledges/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/post-purchase-offers
   */
  getPostPurchaseOffers(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name": string; "headline"?: string; "message"?: string; "product_ids": string; "discount_percent"?: number; "min_quantity"?: number; "default_quantity"?: number; "max_quantity"?: number; "trigger_product_ids"?: string; "min_order_total"?: number; "window_minutes"?: number; "priority"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/post-purchase-offers", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/post-purchase-offers
   */
  postPostPurchaseOffers(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "headline"?: string; "message"?: string; "product_ids": string; "discount_percent"?: number; "min_quantity"?: number; "default_quantity"?: number; "max_quantity"?: number; "trigger_product_ids"?: string; "min_order_total"?: number; "window_minutes"?: number; "priority"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/post-purchase-offers", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/post-purchase-offers/bulk-delete
   */
  postPostPurchaseOffersBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/post-purchase-offers/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/post-purchase-offers/{id}
   */
  getPostPurchaseOffersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "headline"?: string; "message"?: string; "product_ids": string; "discount_percent"?: number; "min_quantity"?: number; "default_quantity"?: number; "max_quantity"?: number; "trigger_product_ids"?: string; "min_order_total"?: number; "window_minutes"?: number; "priority"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/post-purchase-offers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/post-purchase-offers/{id}
   */
  putPostPurchaseOffersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "headline"?: string; "message"?: string; "product_ids": string; "discount_percent"?: number; "min_quantity"?: number; "default_quantity"?: number; "max_quantity"?: number; "trigger_product_ids"?: string; "min_order_total"?: number; "window_minutes"?: number; "priority"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/post-purchase-offers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/post-purchase-offers/{id}
   */
  deletePostPurchaseOffersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "headline"?: string; "message"?: string; "product_ids": string; "discount_percent"?: number; "min_quantity"?: number; "default_quantity"?: number; "max_quantity"?: number; "trigger_product_ids"?: string; "min_order_total"?: number; "window_minutes"?: number; "priority"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/post-purchase-offers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/post-purchase-offers/{id}
   */
  patchPostPurchaseOffersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "headline"?: string; "message"?: string; "product_ids": string; "discount_percent"?: number; "min_quantity"?: number; "default_quantity"?: number; "max_quantity"?: number; "trigger_product_ids"?: string; "min_order_total"?: number; "window_minutes"?: number; "priority"?: number; "is_active"?: boolean; "starts_at"?: string; "ends_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/post-purchase-offers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/posts
   */
  getPosts(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "title": string; "slug"?: string; "poster"?: string; "content": string; "excerpt"?: string; "focus_keyword"?: string; "meta_description"?: string; "canonical_url"?: string; "views"?: number; "published_at"?: string; "status": "published" | "draft" | "archived"; "is_featured"?: boolean; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/posts", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/posts
   */
  postPosts(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "slug"?: string; "poster"?: string; "content": string; "excerpt"?: string; "focus_keyword"?: string; "meta_description"?: string; "canonical_url"?: string; "views"?: number; "published_at"?: string; "status": "published" | "draft" | "archived"; "is_featured"?: boolean; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/posts", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/posts/bulk-delete
   */
  postPostsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/posts/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/posts/{id}
   */
  getPostsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "slug"?: string; "poster"?: string; "content": string; "excerpt"?: string; "focus_keyword"?: string; "meta_description"?: string; "canonical_url"?: string; "views"?: number; "published_at"?: string; "status": "published" | "draft" | "archived"; "is_featured"?: boolean; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/posts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/posts/{id}
   */
  putPostsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "slug"?: string; "poster"?: string; "content": string; "excerpt"?: string; "focus_keyword"?: string; "meta_description"?: string; "canonical_url"?: string; "views"?: number; "published_at"?: string; "status": "published" | "draft" | "archived"; "is_featured"?: boolean; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/posts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/posts/{id}
   */
  deletePostsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "slug"?: string; "poster"?: string; "content": string; "excerpt"?: string; "focus_keyword"?: string; "meta_description"?: string; "canonical_url"?: string; "views"?: number; "published_at"?: string; "status": "published" | "draft" | "archived"; "is_featured"?: boolean; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/posts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/posts/{id}
   */
  patchPostsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "title": string; "slug"?: string; "poster"?: string; "content": string; "excerpt"?: string; "focus_keyword"?: string; "meta_description"?: string; "canonical_url"?: string; "views"?: number; "published_at"?: string; "status": "published" | "draft" | "archived"; "is_featured"?: boolean; "author_id"?: number; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/posts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/print-devices
   */
  getPrintDevices(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "mac_address"?: string; "location"?: string; "terminal"?: string; "status"?: "online" | "offline" | "warning"; "last_ping"?: number; "print_count"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/print-devices", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/print-devices
   */
  postPrintDevices(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "mac_address"?: string; "location"?: string; "terminal"?: string; "status"?: "online" | "offline" | "warning"; "last_ping"?: number; "print_count"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/print-devices", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/print-devices/bulk-delete
   */
  postPrintDevicesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/print-devices/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/print-devices/{id}
   */
  getPrintDevicesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "mac_address"?: string; "location"?: string; "terminal"?: string; "status"?: "online" | "offline" | "warning"; "last_ping"?: number; "print_count"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/print-devices/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/print-devices/{id}
   */
  putPrintDevicesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "mac_address"?: string; "location"?: string; "terminal"?: string; "status"?: "online" | "offline" | "warning"; "last_ping"?: number; "print_count"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/print-devices/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/print-devices/{id}
   */
  deletePrintDevicesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "mac_address"?: string; "location"?: string; "terminal"?: string; "status"?: "online" | "offline" | "warning"; "last_ping"?: number; "print_count"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/print-devices/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/print-devices/{id}
   */
  patchPrintDevicesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "mac_address"?: string; "location"?: string; "terminal"?: string; "status"?: "online" | "offline" | "warning"; "last_ping"?: number; "print_count"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/print-devices/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/print-logs
   */
  getPrintLogs(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "printer"?: string; "document"?: string; "timestamp"?: string; "status"?: "success" | "failed" | "warning"; "size"?: number; "pages"?: number; "duration"?: number; "metadata"?: string; "print_device_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/print-logs", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/print-logs
   */
  postPrintLogs(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "printer"?: string; "document"?: string; "timestamp"?: string; "status"?: "success" | "failed" | "warning"; "size"?: number; "pages"?: number; "duration"?: number; "metadata"?: string; "print_device_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/print-logs", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/print-logs/bulk-delete
   */
  postPrintLogsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/print-logs/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/print-logs/{id}
   */
  getPrintLogsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "printer"?: string; "document"?: string; "timestamp"?: string; "status"?: "success" | "failed" | "warning"; "size"?: number; "pages"?: number; "duration"?: number; "metadata"?: string; "print_device_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/print-logs/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/print-logs/{id}
   */
  putPrintLogsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "printer"?: string; "document"?: string; "timestamp"?: string; "status"?: "success" | "failed" | "warning"; "size"?: number; "pages"?: number; "duration"?: number; "metadata"?: string; "print_device_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/print-logs/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/print-logs/{id}
   */
  deletePrintLogsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "printer"?: string; "document"?: string; "timestamp"?: string; "status"?: "success" | "failed" | "warning"; "size"?: number; "pages"?: number; "duration"?: number; "metadata"?: string; "print_device_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/print-logs/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/print-logs/{id}
   */
  patchPrintLogsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "printer"?: string; "document"?: string; "timestamp"?: string; "status"?: "success" | "failed" | "warning"; "size"?: number; "pages"?: number; "duration"?: number; "metadata"?: string; "print_device_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/print-logs/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/product-categories
   */
  getProductCategories(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "description"?: string; "slug"?: string; "image_url"?: string; "is_active"?: boolean; "parent_category_id"?: number; "display_order"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/product-categories", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/product-categories
   */
  postProductCategories(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "slug"?: string; "image_url"?: string; "is_active"?: boolean; "parent_category_id"?: number; "display_order"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/product-categories", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/product-categories/bulk-delete
   */
  postProductCategoriesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/product-categories/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/product-categories/{id}
   */
  getProductCategoriesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "slug"?: string; "image_url"?: string; "is_active"?: boolean; "parent_category_id"?: number; "display_order"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/product-categories/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/product-categories/{id}
   */
  putProductCategoriesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "slug"?: string; "image_url"?: string; "is_active"?: boolean; "parent_category_id"?: number; "display_order"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/product-categories/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/product-categories/{id}
   */
  deleteProductCategoriesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "slug"?: string; "image_url"?: string; "is_active"?: boolean; "parent_category_id"?: number; "display_order"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/product-categories/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/product-categories/{id}
   */
  patchProductCategoriesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "slug"?: string; "image_url"?: string; "is_active"?: boolean; "parent_category_id"?: number; "display_order"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/product-categories/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/product-manufacturers
   */
  getProductManufacturers(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "manufacturer"?: string; "description"?: string; "country"?: string; "featured"?: boolean; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/product-manufacturers", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/product-manufacturers
   */
  postProductManufacturers(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "manufacturer"?: string; "description"?: string; "country"?: string; "featured"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/product-manufacturers", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/product-manufacturers/bulk-delete
   */
  postProductManufacturersBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/product-manufacturers/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/product-manufacturers/{id}
   */
  getProductManufacturersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "manufacturer"?: string; "description"?: string; "country"?: string; "featured"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/product-manufacturers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/product-manufacturers/{id}
   */
  putProductManufacturersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "manufacturer"?: string; "description"?: string; "country"?: string; "featured"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/product-manufacturers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/product-manufacturers/{id}
   */
  deleteProductManufacturersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "manufacturer"?: string; "description"?: string; "country"?: string; "featured"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/product-manufacturers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/product-manufacturers/{id}
   */
  patchProductManufacturersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "manufacturer"?: string; "description"?: string; "country"?: string; "featured"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/product-manufacturers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/product-reviews
   */
  getProductReviews(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "rating"?: number; "title"?: string; "content"?: string; "is_verified_purchase"?: boolean; "is_approved"?: boolean; "is_featured"?: boolean; "helpful_votes"?: number; "unhelpful_votes"?: number; "purchase_date"?: string; "images"?: string; "product_id"?: number; "customer_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/product-reviews", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/product-reviews
   */
  postProductReviews(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "rating"?: number; "title"?: string; "content"?: string; "is_verified_purchase"?: boolean; "is_approved"?: boolean; "is_featured"?: boolean; "helpful_votes"?: number; "unhelpful_votes"?: number; "purchase_date"?: string; "images"?: string; "product_id"?: number; "customer_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/product-reviews", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/product-reviews/bulk-delete
   */
  postProductReviewsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/product-reviews/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/product-reviews/{id}
   */
  getProductReviewsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "rating"?: number; "title"?: string; "content"?: string; "is_verified_purchase"?: boolean; "is_approved"?: boolean; "is_featured"?: boolean; "helpful_votes"?: number; "unhelpful_votes"?: number; "purchase_date"?: string; "images"?: string; "product_id"?: number; "customer_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/product-reviews/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/product-reviews/{id}
   */
  putProductReviewsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "rating"?: number; "title"?: string; "content"?: string; "is_verified_purchase"?: boolean; "is_approved"?: boolean; "is_featured"?: boolean; "helpful_votes"?: number; "unhelpful_votes"?: number; "purchase_date"?: string; "images"?: string; "product_id"?: number; "customer_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/product-reviews/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/product-reviews/{id}
   */
  deleteProductReviewsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "rating"?: number; "title"?: string; "content"?: string; "is_verified_purchase"?: boolean; "is_approved"?: boolean; "is_featured"?: boolean; "helpful_votes"?: number; "unhelpful_votes"?: number; "purchase_date"?: string; "images"?: string; "product_id"?: number; "customer_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/product-reviews/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/product-reviews/{id}
   */
  patchProductReviewsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "rating"?: number; "title"?: string; "content"?: string; "is_verified_purchase"?: boolean; "is_approved"?: boolean; "is_featured"?: boolean; "helpful_votes"?: number; "unhelpful_votes"?: number; "purchase_date"?: string; "images"?: string; "product_id"?: number; "customer_id"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/product-reviews/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/product-units
   */
  getProductUnits(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "abbreviation"?: string; "type"?: string; "description"?: string; "is_default"?: boolean; "product_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/product-units", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/product-units
   */
  postProductUnits(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "abbreviation"?: string; "type"?: string; "description"?: string; "is_default"?: boolean; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/product-units", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/product-units/bulk-delete
   */
  postProductUnitsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/product-units/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/product-units/{id}
   */
  getProductUnitsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "abbreviation"?: string; "type"?: string; "description"?: string; "is_default"?: boolean; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/product-units/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/product-units/{id}
   */
  putProductUnitsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "abbreviation"?: string; "type"?: string; "description"?: string; "is_default"?: boolean; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/product-units/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/product-units/{id}
   */
  deleteProductUnitsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "abbreviation"?: string; "type"?: string; "description"?: string; "is_default"?: boolean; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/product-units/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/product-units/{id}
   */
  patchProductUnitsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "abbreviation"?: string; "type"?: string; "description"?: string; "is_default"?: boolean; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/product-units/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/product-variants
   */
  getProductVariants(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "variant"?: string; "type"?: string; "description"?: string; "options"?: string; "status"?: "active" | "inactive" | "draft"; "sku"?: string; "price"?: number; "compare_at_price"?: number; "inventory_count"?: number; "product_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/product-variants", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/product-variants
   */
  postProductVariants(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "variant"?: string; "type"?: string; "description"?: string; "options"?: string; "status"?: "active" | "inactive" | "draft"; "sku"?: string; "price"?: number; "compare_at_price"?: number; "inventory_count"?: number; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/product-variants", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/product-variants/bulk-delete
   */
  postProductVariantsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/product-variants/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/product-variants/{id}
   */
  getProductVariantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "variant"?: string; "type"?: string; "description"?: string; "options"?: string; "status"?: "active" | "inactive" | "draft"; "sku"?: string; "price"?: number; "compare_at_price"?: number; "inventory_count"?: number; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/product-variants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/product-variants/{id}
   */
  putProductVariantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "variant"?: string; "type"?: string; "description"?: string; "options"?: string; "status"?: "active" | "inactive" | "draft"; "sku"?: string; "price"?: number; "compare_at_price"?: number; "inventory_count"?: number; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/product-variants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/product-variants/{id}
   */
  deleteProductVariantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "variant"?: string; "type"?: string; "description"?: string; "options"?: string; "status"?: "active" | "inactive" | "draft"; "sku"?: string; "price"?: number; "compare_at_price"?: number; "inventory_count"?: number; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/product-variants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/product-variants/{id}
   */
  patchProductVariantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "variant"?: string; "type"?: string; "description"?: string; "options"?: string; "status"?: "active" | "inactive" | "draft"; "sku"?: string; "price"?: number; "compare_at_price"?: number; "inventory_count"?: number; "product_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/product-variants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/products
   */
  getProducts(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "slug"?: string; "description"?: string; "price"?: number; "image_url"?: string; "is_available"?: boolean; "inventory_count"?: number; "preparation_time"?: number; "allergens"?: string; "nutritional_info"?: string; "category_id"?: number; "manufacturer_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/products", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/products
   */
  postProducts(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "slug"?: string; "description"?: string; "price"?: number; "image_url"?: string; "is_available"?: boolean; "inventory_count"?: number; "preparation_time"?: number; "allergens"?: string; "nutritional_info"?: string; "category_id"?: number; "manufacturer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/products", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/products/bulk-delete
   */
  postProductsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/products/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/products/{id}
   */
  getProductsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "slug"?: string; "description"?: string; "price"?: number; "image_url"?: string; "is_available"?: boolean; "inventory_count"?: number; "preparation_time"?: number; "allergens"?: string; "nutritional_info"?: string; "category_id"?: number; "manufacturer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/products/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/products/{id}
   */
  putProductsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "slug"?: string; "description"?: string; "price"?: number; "image_url"?: string; "is_available"?: boolean; "inventory_count"?: number; "preparation_time"?: number; "allergens"?: string; "nutritional_info"?: string; "category_id"?: number; "manufacturer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/products/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/products/{id}
   */
  deleteProductsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "slug"?: string; "description"?: string; "price"?: number; "image_url"?: string; "is_available"?: boolean; "inventory_count"?: number; "preparation_time"?: number; "allergens"?: string; "nutritional_info"?: string; "category_id"?: number; "manufacturer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/products/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/products/{id}
   */
  patchProductsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "slug"?: string; "description"?: string; "price"?: number; "image_url"?: string; "is_available"?: boolean; "inventory_count"?: number; "preparation_time"?: number; "allergens"?: string; "nutritional_info"?: string; "category_id"?: number; "manufacturer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/products/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/profiles/{handle}
   */
  getProfilesHandle(input: { "handle": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/profiles/{handle}", input ?? {}, [{"name":"handle","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/query-logs
   */
  getQueryLogs(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "query": string; "normalized_query"?: string; "duration"?: number; "connection"?: string; "status"?: "completed" | "failed" | "slow"; "error"?: string; "executed_at": string; "model"?: string; "method"?: string; "line"?: number; "memory_usage"?: number; "rows_affected"?: number; "transaction_id"?: string; "tags"?: string; "affected_tables"?: string; "indexes_used"?: string; "missing_indexes"?: string; "explain_plan"?: string; "optimization_suggestions"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/query-logs", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/query-logs/{id}
   */
  getQueryLogsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "query": string; "normalized_query"?: string; "duration"?: number; "connection"?: string; "status"?: "completed" | "failed" | "slow"; "error"?: string; "executed_at": string; "model"?: string; "method"?: string; "line"?: number; "memory_usage"?: number; "rows_affected"?: number; "transaction_id"?: string; "tags"?: string; "affected_tables"?: string; "indexes_used"?: string; "missing_indexes"?: string; "explain_plan"?: string; "optimization_suggestions"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/query-logs/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/redirects
   */
  getRedirects(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "from_path": string; "to_path": string; "status_code"?: number; "source"?: "slug-change" | "manual"; "site_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/redirects", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/redirects
   */
  postRedirects(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "from_path": string; "to_path": string; "status_code"?: number; "source"?: "slug-change" | "manual"; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/redirects", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/redirects/bulk-delete
   */
  postRedirectsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/redirects/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/redirects/{id}
   */
  getRedirectsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "from_path": string; "to_path": string; "status_code"?: number; "source"?: "slug-change" | "manual"; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/redirects/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/redirects/{id}
   */
  putRedirectsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "from_path": string; "to_path": string; "status_code"?: number; "source"?: "slug-change" | "manual"; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/redirects/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/redirects/{id}
   */
  deleteRedirectsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "from_path": string; "to_path": string; "status_code"?: number; "source"?: "slug-change" | "manual"; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/redirects/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/redirects/{id}
   */
  patchRedirectsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "from_path": string; "to_path": string; "status_code"?: number; "source"?: "slug-change" | "manual"; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/redirects/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/releases
   */
  getReleases(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "version"?: string; "type"?: string; "status"?: string; "notes"?: string; "downloads"?: number; "author"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/releases", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/releases/{id}
   */
  getReleasesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "version"?: string; "type"?: string; "status"?: string; "notes"?: string; "downloads"?: number; "author"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/releases/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/requests
   */
  getRequests(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "method"?: string; "path"?: string; "status_code"?: number; "duration_ms"?: number; "ip_address"?: string; "memory_usage"?: number; "user_agent"?: string; "error_message"?: string; "created_at"?: string; "updated_at"?: string; "deleted_at"?: string | null }> }>> {
    return request(config, "GET", "/api/requests", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/requests
   */
  postRequests(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "method"?: string; "path"?: string; "status_code"?: number; "duration_ms"?: number; "ip_address"?: string; "memory_usage"?: number; "user_agent"?: string; "error_message"?: string; "created_at"?: string; "updated_at"?: string; "deleted_at"?: string | null } }>> {
    return request(config, "POST", "/api/requests", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/requests/bulk-delete
   */
  postRequestsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/requests/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/requests/{id}
   */
  getRequestsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "method"?: string; "path"?: string; "status_code"?: number; "duration_ms"?: number; "ip_address"?: string; "memory_usage"?: number; "user_agent"?: string; "error_message"?: string; "created_at"?: string; "updated_at"?: string; "deleted_at"?: string | null } }>> {
    return request(config, "GET", "/api/requests/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/requests/{id}
   */
  putRequestsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "method"?: string; "path"?: string; "status_code"?: number; "duration_ms"?: number; "ip_address"?: string; "memory_usage"?: number; "user_agent"?: string; "error_message"?: string; "created_at"?: string; "updated_at"?: string; "deleted_at"?: string | null } }>> {
    return request(config, "PUT", "/api/requests/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/requests/{id}
   */
  deleteRequestsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "method"?: string; "path"?: string; "status_code"?: number; "duration_ms"?: number; "ip_address"?: string; "memory_usage"?: number; "user_agent"?: string; "error_message"?: string; "created_at"?: string; "updated_at"?: string; "deleted_at"?: string | null } }>> {
    return request(config, "DELETE", "/api/requests/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/requests/{id}
   */
  patchRequestsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "method"?: string; "path"?: string; "status_code"?: number; "duration_ms"?: number; "ip_address"?: string; "memory_usage"?: number; "user_agent"?: string; "error_message"?: string; "created_at"?: string; "updated_at"?: string; "deleted_at"?: string | null } }>> {
    return request(config, "PATCH", "/api/requests/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/sender-domains
   */
  getSenderDomains(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "domain": string; "status": "pending" | "verified" | "failed" | "disabled"; "selector": string; "dns_records"?: string; "verified_at"?: string; "last_checked_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/sender-domains", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/sender-domains
   */
  postSenderDomains(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "domain": string; "status": "pending" | "verified" | "failed" | "disabled"; "selector": string; "dns_records"?: string; "verified_at"?: string; "last_checked_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/sender-domains", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/sender-domains/bulk-delete
   */
  postSenderDomainsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/sender-domains/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/sender-domains/{id}
   */
  getSenderDomainsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "domain": string; "status": "pending" | "verified" | "failed" | "disabled"; "selector": string; "dns_records"?: string; "verified_at"?: string; "last_checked_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/sender-domains/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/sender-domains/{id}
   */
  putSenderDomainsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "domain": string; "status": "pending" | "verified" | "failed" | "disabled"; "selector": string; "dns_records"?: string; "verified_at"?: string; "last_checked_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/sender-domains/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/sender-domains/{id}
   */
  deleteSenderDomainsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "domain": string; "status": "pending" | "verified" | "failed" | "disabled"; "selector": string; "dns_records"?: string; "verified_at"?: string; "last_checked_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/sender-domains/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/sender-domains/{id}
   */
  patchSenderDomainsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "domain": string; "status": "pending" | "verified" | "failed" | "disabled"; "selector": string; "dns_records"?: string; "verified_at"?: string; "last_checked_at"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/sender-domains/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/shipping-methods
   */
  getShippingMethods(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "description"?: string; "base_rate"?: number; "free_shipping"?: number; "status"?: "active" | "inactive" | "draft"; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/shipping-methods", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/shipping-methods
   */
  postShippingMethods(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "base_rate"?: number; "free_shipping"?: number; "status"?: "active" | "inactive" | "draft"; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/shipping-methods", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/shipping-methods/bulk-delete
   */
  postShippingMethodsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/shipping-methods/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/shipping-methods/{id}
   */
  getShippingMethodsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "base_rate"?: number; "free_shipping"?: number; "status"?: "active" | "inactive" | "draft"; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/shipping-methods/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/shipping-methods/{id}
   */
  putShippingMethodsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "base_rate"?: number; "free_shipping"?: number; "status"?: "active" | "inactive" | "draft"; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/shipping-methods/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/shipping-methods/{id}
   */
  deleteShippingMethodsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "base_rate"?: number; "free_shipping"?: number; "status"?: "active" | "inactive" | "draft"; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/shipping-methods/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/shipping-methods/{id}
   */
  patchShippingMethodsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "base_rate"?: number; "free_shipping"?: number; "status"?: "active" | "inactive" | "draft"; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/shipping-methods/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/shipping-rates
   */
  getShippingRates(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "weight_from"?: number; "weight_to"?: number; "rate"?: number; "shipping_method_id"?: number; "shipping_zone_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/shipping-rates", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/shipping-rates
   */
  postShippingRates(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "weight_from"?: number; "weight_to"?: number; "rate"?: number; "shipping_method_id"?: number; "shipping_zone_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/shipping-rates", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/shipping-rates/bulk-delete
   */
  postShippingRatesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/shipping-rates/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/shipping-rates/{id}
   */
  getShippingRatesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "weight_from"?: number; "weight_to"?: number; "rate"?: number; "shipping_method_id"?: number; "shipping_zone_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/shipping-rates/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/shipping-rates/{id}
   */
  putShippingRatesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "weight_from"?: number; "weight_to"?: number; "rate"?: number; "shipping_method_id"?: number; "shipping_zone_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/shipping-rates/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/shipping-rates/{id}
   */
  deleteShippingRatesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "weight_from"?: number; "weight_to"?: number; "rate"?: number; "shipping_method_id"?: number; "shipping_zone_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/shipping-rates/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/shipping-rates/{id}
   */
  patchShippingRatesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "weight_from"?: number; "weight_to"?: number; "rate"?: number; "shipping_method_id"?: number; "shipping_zone_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/shipping-rates/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/shipping-zones
   */
  getShippingZones(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "countries"?: string; "regions"?: string; "postal_codes"?: string; "status"?: "active" | "inactive" | "draft"; "shipping_method_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/shipping-zones", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/shipping-zones
   */
  postShippingZones(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "countries"?: string; "regions"?: string; "postal_codes"?: string; "status"?: "active" | "inactive" | "draft"; "shipping_method_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/shipping-zones", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/shipping-zones/bulk-delete
   */
  postShippingZonesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/shipping-zones/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/shipping-zones/{id}
   */
  getShippingZonesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "countries"?: string; "regions"?: string; "postal_codes"?: string; "status"?: "active" | "inactive" | "draft"; "shipping_method_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/shipping-zones/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/shipping-zones/{id}
   */
  putShippingZonesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "countries"?: string; "regions"?: string; "postal_codes"?: string; "status"?: "active" | "inactive" | "draft"; "shipping_method_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/shipping-zones/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/shipping-zones/{id}
   */
  deleteShippingZonesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "countries"?: string; "regions"?: string; "postal_codes"?: string; "status"?: "active" | "inactive" | "draft"; "shipping_method_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/shipping-zones/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/shipping-zones/{id}
   */
  patchShippingZonesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "countries"?: string; "regions"?: string; "postal_codes"?: string; "status"?: "active" | "inactive" | "draft"; "shipping_method_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/shipping-zones/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/site-domains
   */
  getSiteDomains(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "domain": string; "is_primary"?: boolean; "verified_at"?: string; "ssl_status"?: "pending" | "issued" | "failed"; "site_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/site-domains", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/site-domains
   */
  postSiteDomains(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "domain": string; "is_primary"?: boolean; "verified_at"?: string; "ssl_status"?: "pending" | "issued" | "failed"; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/site-domains", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/site-domains/bulk-delete
   */
  postSiteDomainsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/site-domains/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/site-domains/{id}
   */
  getSiteDomainsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "domain": string; "is_primary"?: boolean; "verified_at"?: string; "ssl_status"?: "pending" | "issued" | "failed"; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/site-domains/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/site-domains/{id}
   */
  putSiteDomainsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "domain": string; "is_primary"?: boolean; "verified_at"?: string; "ssl_status"?: "pending" | "issued" | "failed"; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/site-domains/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/site-domains/{id}
   */
  deleteSiteDomainsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "domain": string; "is_primary"?: boolean; "verified_at"?: string; "ssl_status"?: "pending" | "issued" | "failed"; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/site-domains/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/site-domains/{id}
   */
  patchSiteDomainsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "domain": string; "is_primary"?: boolean; "verified_at"?: string; "ssl_status"?: "pending" | "issued" | "failed"; "site_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/site-domains/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/sites
   */
  getSites(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name": string; "subdomain": string; "status": "active" | "suspended" | "archived"; "settings"?: string; "timezone"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/sites", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/sites
   */
  postSites(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "subdomain": string; "status": "active" | "suspended" | "archived"; "settings"?: string; "timezone"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/sites", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/sites/bulk-delete
   */
  postSitesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/sites/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/sites/{id}
   */
  getSitesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "subdomain": string; "status": "active" | "suspended" | "archived"; "settings"?: string; "timezone"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/sites/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/sites/{id}
   */
  putSitesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "subdomain": string; "status": "active" | "suspended" | "archived"; "settings"?: string; "timezone"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/sites/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/sites/{id}
   */
  deleteSitesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "subdomain": string; "status": "active" | "suspended" | "archived"; "settings"?: string; "timezone"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/sites/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/sites/{id}
   */
  patchSitesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "subdomain": string; "status": "active" | "suspended" | "archived"; "settings"?: string; "timezone"?: string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/sites/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/social-posts
   */
  getSocialPosts(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "content": string; "platform": "twitter" | "facebook" | "instagram" | "linkedin" | "tiktok" | "youtube"; "status": "draft" | "scheduled" | "published" | "failed"; "scheduled_at"?: string; "published_at"?: string; "likes"?: number; "shares"?: number; "comments"?: number; "reach"?: number; "image_url"?: string; "external_id"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/social-posts", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/social-posts
   */
  postSocialPosts(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "content": string; "platform": "twitter" | "facebook" | "instagram" | "linkedin" | "tiktok" | "youtube"; "status": "draft" | "scheduled" | "published" | "failed"; "scheduled_at"?: string; "published_at"?: string; "likes"?: number; "shares"?: number; "comments"?: number; "reach"?: number; "image_url"?: string; "external_id"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/social-posts", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/social-posts/bulk-delete
   */
  postSocialPostsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/social-posts/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/social-posts/{id}
   */
  getSocialPostsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "content": string; "platform": "twitter" | "facebook" | "instagram" | "linkedin" | "tiktok" | "youtube"; "status": "draft" | "scheduled" | "published" | "failed"; "scheduled_at"?: string; "published_at"?: string; "likes"?: number; "shares"?: number; "comments"?: number; "reach"?: number; "image_url"?: string; "external_id"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/social-posts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/social-posts/{id}
   */
  putSocialPostsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "content": string; "platform": "twitter" | "facebook" | "instagram" | "linkedin" | "tiktok" | "youtube"; "status": "draft" | "scheduled" | "published" | "failed"; "scheduled_at"?: string; "published_at"?: string; "likes"?: number; "shares"?: number; "comments"?: number; "reach"?: number; "image_url"?: string; "external_id"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/social-posts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/social-posts/{id}
   */
  deleteSocialPostsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "content": string; "platform": "twitter" | "facebook" | "instagram" | "linkedin" | "tiktok" | "youtube"; "status": "draft" | "scheduled" | "published" | "failed"; "scheduled_at"?: string; "published_at"?: string; "likes"?: number; "shares"?: number; "comments"?: number; "reach"?: number; "image_url"?: string; "external_id"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/social-posts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/social-posts/{id}
   */
  patchSocialPostsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "content": string; "platform": "twitter" | "facebook" | "instagram" | "linkedin" | "tiktok" | "youtube"; "status": "draft" | "scheduled" | "published" | "failed"; "scheduled_at"?: string; "published_at"?: string; "likes"?: number; "shares"?: number; "comments"?: number; "reach"?: number; "image_url"?: string; "external_id"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/social-posts/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/social/chat/{userId}
   */
  getSocialChatUserId(input: { "userId": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/social/chat/{userId}", input ?? {}, [{"name":"userId","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/social/chat/{userId}
   */
  postSocialChatUserId(input: { "userId": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/social/chat/{userId}", input ?? {}, [{"name":"userId","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/social/friends
   */
  getSocialFriends(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/social/friends", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/social/friends/block
   */
  postSocialFriendsBlock(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/social/friends/block", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/social/friends/request
   */
  postSocialFriendsRequest(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/social/friends/request", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/social/friends/unblock
   */
  postSocialFriendsUnblock(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/social/friends/unblock", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/social/friends/{id}/accept
   */
  postSocialFriendsIdAccept(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/social/friends/{id}/accept", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/social/friends/{id}/decline
   */
  postSocialFriendsIdDecline(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/social/friends/{id}/decline", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/social/friends/{id}/remove
   */
  postSocialFriendsIdRemove(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/social/friends/{id}/remove", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/social/invites
   */
  postSocialInvites(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/social/invites", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/social/invites/{id}/dismiss
   */
  postSocialInvitesIdDismiss(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/social/invites/{id}/dismiss", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/social/profile
   */
  getSocialProfile(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/social/profile", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/social/profile
   */
  postSocialProfile(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/social/profile", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/social/unread
   */
  getSocialUnread(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/social/unread", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/subscriber-emails
   */
  getSubscriberEmails(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "email": string; "source"?: string; "subscriber_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/subscriber-emails", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/subscriber-emails/{id}
   */
  getSubscriberEmailsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "email": string; "source"?: string; "subscriber_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/subscriber-emails/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/subscribers
   */
  getSubscribers(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "email": string; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "unsubscribed_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/subscribers", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/subscribers
   */
  postSubscribers(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "email": string; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "unsubscribed_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/subscribers", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/subscribers/bulk-delete
   */
  postSubscribersBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/subscribers/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/subscribers/{id}
   */
  getSubscribersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "email": string; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "unsubscribed_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/subscribers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/subscribers/{id}
   */
  putSubscribersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "email": string; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "unsubscribed_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/subscribers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/subscribers/{id}
   */
  deleteSubscribersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "email": string; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "unsubscribed_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/subscribers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/subscribers/{id}
   */
  patchSubscribersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "email": string; "status": "subscribed" | "unsubscribed" | "pending" | "bounced" | "complained"; "source"?: string; "unsubscribed_at"?: string; "user_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/subscribers/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/tags
   */
  getTags(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name": string; "slug": string; "description"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/tags", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/tags
   */
  postTags(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "slug": string; "description"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/tags", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/tags/bulk-delete
   */
  postTagsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/tags/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/tags/{id}
   */
  getTagsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "slug": string; "description"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/tags/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/tags/{id}
   */
  putTagsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "slug": string; "description"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/tags/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/tags/{id}
   */
  deleteTagsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "slug": string; "description"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/tags/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/tags/{id}
   */
  patchTagsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name": string; "slug": string; "description"?: string; "color"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/tags/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/tax-rates
   */
  getTaxRates(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "rate"?: number; "type"?: string; "country"?: string; "region"?: "North America" | "South America" | "Europe" | "Asia" | "Africa" | "Oceania" | "Antarctica"; "status"?: "active" | "inactive"; "is_default"?: boolean; "code"?: string; "exemptible"?: boolean; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/tax-rates", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/tax-rates
   */
  postTaxRates(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "rate"?: number; "type"?: string; "country"?: string; "region"?: "North America" | "South America" | "Europe" | "Asia" | "Africa" | "Oceania" | "Antarctica"; "status"?: "active" | "inactive"; "is_default"?: boolean; "code"?: string; "exemptible"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/tax-rates", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/tax-rates/bulk-delete
   */
  postTaxRatesBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/tax-rates/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/tax-rates/{id}
   */
  getTaxRatesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "rate"?: number; "type"?: string; "country"?: string; "region"?: "North America" | "South America" | "Europe" | "Asia" | "Africa" | "Oceania" | "Antarctica"; "status"?: "active" | "inactive"; "is_default"?: boolean; "code"?: string; "exemptible"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/tax-rates/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/tax-rates/{id}
   */
  putTaxRatesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "rate"?: number; "type"?: string; "country"?: string; "region"?: "North America" | "South America" | "Europe" | "Asia" | "Africa" | "Oceania" | "Antarctica"; "status"?: "active" | "inactive"; "is_default"?: boolean; "code"?: string; "exemptible"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/tax-rates/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/tax-rates/{id}
   */
  deleteTaxRatesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "rate"?: number; "type"?: string; "country"?: string; "region"?: "North America" | "South America" | "Europe" | "Asia" | "Africa" | "Oceania" | "Antarctica"; "status"?: "active" | "inactive"; "is_default"?: boolean; "code"?: string; "exemptible"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/tax-rates/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/tax-rates/{id}
   */
  patchTaxRatesId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "rate"?: number; "type"?: string; "country"?: string; "region"?: "North America" | "South America" | "Europe" | "Asia" | "Africa" | "Oceania" | "Antarctica"; "status"?: "active" | "inactive"; "is_default"?: boolean; "code"?: string; "exemptible"?: boolean; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/tax-rates/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/team-invitations
   */
  getTeamInvitations(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "team_id": number; "email": string; "role": "admin" | "member" | "viewer"; "invited_by_user_id"?: number; "accepted_by_user_id"?: number; "status": "pending" | "accepted" | "revoked" | "expired"; "delivery_status": "pending" | "sent" | "failed"; "expires_at": string; "delivered_at"?: string; "accepted_at"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/team-invitations", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/team-invitations/{id}
   */
  getTeamInvitationsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "team_id": number; "email": string; "role": "admin" | "member" | "viewer"; "invited_by_user_id"?: number; "accepted_by_user_id"?: number; "status": "pending" | "accepted" | "revoked" | "expired"; "delivery_status": "pending" | "sent" | "failed"; "expires_at": string; "delivered_at"?: string; "accepted_at"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/team-invitations/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/team-members
   */
  getTeamMembers(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "team_id": number; "user_id": number; "role": "owner" | "admin" | "member" | "viewer"; "status": "active" | "suspended"; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/team-members", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/team-members/{id}
   */
  getTeamMembersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "team_id": number; "user_id": number; "role": "owner" | "admin" | "member" | "viewer"; "status": "active" | "suspended"; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/team-members/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/teams
   */
  getTeams(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "description"?: string; "member_count"?: number; "status"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/teams", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/teams/{id}
   */
  getTeamsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "description"?: string; "member_count"?: number; "status"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/teams/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/transactions
   */
  getTransactions(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "amount"?: number; "status"?: string; "payment_method"?: string; "transaction_reference"?: string; "loyalty_points_earned"?: number; "loyalty_points_redeemed"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/transactions", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/transactions/{id}
   */
  getTransactionsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "amount"?: number; "status"?: string; "payment_method"?: string; "transaction_reference"?: string; "loyalty_points_earned"?: number; "loyalty_points_redeemed"?: number; "order_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/transactions/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/usage-events
   */
  getUsageEvents(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "meter": "contacts" | "email_sends" | "sms_segments" | "ai_generations" | "storage_bytes"; "quantity": number; "idempotency_key": string; "metadata"?: string; "occurred_at": string; "team_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/usage-events", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/usage-events/{id}
   */
  getUsageEventsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "meter": "contacts" | "email_sends" | "sms_segments" | "ai_generations" | "storage_bytes"; "quantity": number; "idempotency_key": string; "metadata"?: string; "occurred_at": string; "team_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/usage-events/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/users
   */
  getUsers(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "email"?: string; "avatar"?: string; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/users", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/users
   */
  postUsers(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "avatar"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/users", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/users/{id}
   */
  getUsersId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "avatar"?: string; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/users/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/waitlist-products
   */
  getWaitlistProducts(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "quantity"?: number; "notification_preference"?: "sms" | "email" | "both"; "source"?: string; "notes"?: string; "status"?: "waiting" | "purchased" | "notified" | "cancelled"; "notified_at"?: string; "purchased_at"?: string; "cancelled_at"?: string; "product_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/waitlist-products", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/waitlist-products
   */
  postWaitlistProducts(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "quantity"?: number; "notification_preference"?: "sms" | "email" | "both"; "source"?: string; "notes"?: string; "status"?: "waiting" | "purchased" | "notified" | "cancelled"; "notified_at"?: string; "purchased_at"?: string; "cancelled_at"?: string; "product_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/waitlist-products", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/waitlist-products/bulk-delete
   */
  postWaitlistProductsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/waitlist-products/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/waitlist-products/{id}
   */
  getWaitlistProductsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "quantity"?: number; "notification_preference"?: "sms" | "email" | "both"; "source"?: string; "notes"?: string; "status"?: "waiting" | "purchased" | "notified" | "cancelled"; "notified_at"?: string; "purchased_at"?: string; "cancelled_at"?: string; "product_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/waitlist-products/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/waitlist-products/{id}
   */
  putWaitlistProductsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "quantity"?: number; "notification_preference"?: "sms" | "email" | "both"; "source"?: string; "notes"?: string; "status"?: "waiting" | "purchased" | "notified" | "cancelled"; "notified_at"?: string; "purchased_at"?: string; "cancelled_at"?: string; "product_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/waitlist-products/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/waitlist-products/{id}
   */
  deleteWaitlistProductsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "quantity"?: number; "notification_preference"?: "sms" | "email" | "both"; "source"?: string; "notes"?: string; "status"?: "waiting" | "purchased" | "notified" | "cancelled"; "notified_at"?: string; "purchased_at"?: string; "cancelled_at"?: string; "product_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/waitlist-products/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/waitlist-products/{id}
   */
  patchWaitlistProductsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "quantity"?: number; "notification_preference"?: "sms" | "email" | "both"; "source"?: string; "notes"?: string; "status"?: "waiting" | "purchased" | "notified" | "cancelled"; "notified_at"?: string; "purchased_at"?: string; "cancelled_at"?: string; "product_id"?: number; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/waitlist-products/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/waitlist-restaurants
   */
  getWaitlistRestaurants(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "party_size"?: number; "check_in_time"?: string; "table_preference"?: "indoor" | "bar" | "booth" | "no_preference"; "status"?: "waiting" | "seated" | "cancelled" | "no_show"; "quoted_wait_time"?: number; "actual_wait_time"?: number; "queue_position"?: number; "seated_at"?: string; "no_show_at"?: string; "cancelled_at"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/waitlist-restaurants", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/waitlist-restaurants
   */
  postWaitlistRestaurants(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "party_size"?: number; "check_in_time"?: string; "table_preference"?: "indoor" | "bar" | "booth" | "no_preference"; "status"?: "waiting" | "seated" | "cancelled" | "no_show"; "quoted_wait_time"?: number; "actual_wait_time"?: number; "queue_position"?: number; "seated_at"?: string; "no_show_at"?: string; "cancelled_at"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/waitlist-restaurants", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/waitlist-restaurants/bulk-delete
   */
  postWaitlistRestaurantsBulkDelete(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/waitlist-restaurants/bulk-delete", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/waitlist-restaurants/{id}
   */
  getWaitlistRestaurantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "party_size"?: number; "check_in_time"?: string; "table_preference"?: "indoor" | "bar" | "booth" | "no_preference"; "status"?: "waiting" | "seated" | "cancelled" | "no_show"; "quoted_wait_time"?: number; "actual_wait_time"?: number; "queue_position"?: number; "seated_at"?: string; "no_show_at"?: string; "cancelled_at"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/waitlist-restaurants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PUT /api/waitlist-restaurants/{id}
   */
  putWaitlistRestaurantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "party_size"?: number; "check_in_time"?: string; "table_preference"?: "indoor" | "bar" | "booth" | "no_preference"; "status"?: "waiting" | "seated" | "cancelled" | "no_show"; "quoted_wait_time"?: number; "actual_wait_time"?: number; "queue_position"?: number; "seated_at"?: string; "no_show_at"?: string; "cancelled_at"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PUT", "/api/waitlist-restaurants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * DELETE /api/waitlist-restaurants/{id}
   */
  deleteWaitlistRestaurantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "party_size"?: number; "check_in_time"?: string; "table_preference"?: "indoor" | "bar" | "booth" | "no_preference"; "status"?: "waiting" | "seated" | "cancelled" | "no_show"; "quoted_wait_time"?: number; "actual_wait_time"?: number; "queue_position"?: number; "seated_at"?: string; "no_show_at"?: string; "cancelled_at"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "DELETE", "/api/waitlist-restaurants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * PATCH /api/waitlist-restaurants/{id}
   */
  patchWaitlistRestaurantsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "uuid": string; "name"?: string; "email"?: string; "phone"?: string; "party_size"?: number; "check_in_time"?: string; "table_preference"?: "indoor" | "bar" | "booth" | "no_preference"; "status"?: "waiting" | "seated" | "cancelled" | "no_show"; "quoted_wait_time"?: number; "actual_wait_time"?: number; "queue_position"?: number; "seated_at"?: string; "no_show_at"?: string; "cancelled_at"?: string; "customer_id"?: number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "PATCH", "/api/waitlist-restaurants/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/websockets
   */
  getWebsockets(options?: RequestOptions): Promise<ApiResult<{ "data": Array<{ "id": number; "type": "disconnection" | "error" | "success"; "socket": string; "details": string; "time": number; "created_at"?: string; "updated_at"?: string }> }>> {
    return request(config, "GET", "/api/websockets", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/websockets
   */
  postWebsockets(options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "type": "disconnection" | "error" | "success"; "socket": string; "details": string; "time": number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "POST", "/api/websockets", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/websockets/{id}
   */
  getWebsocketsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<{ "data": { "id": number; "type": "disconnection" | "error" | "success"; "socket": string; "details": string; "time": number; "created_at"?: string; "updated_at"?: string } }>> {
    return request(config, "GET", "/api/websockets/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/workshop/maps
   */
  getWorkshopMaps(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/workshop/maps", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /api/workshop/maps
   */
  postWorkshopMaps(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/workshop/maps", {}, [], null, "application/json", [], options)
  },

  /**
   * GET /api/workshop/maps/{id}
   */
  getWorkshopMapsId(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/workshop/maps/{id}", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /api/workshop/maps/{id}/comments
   */
  getWorkshopMapsIdComments(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/api/workshop/maps/{id}/comments", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/workshop/maps/{id}/comments
   */
  postWorkshopMapsIdComments(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/workshop/maps/{id}/comments", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/workshop/maps/{id}/play
   */
  postWorkshopMapsIdPlay(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/workshop/maps/{id}/play", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * POST /api/workshop/maps/{id}/upvote
   */
  postWorkshopMapsIdUpvote(input: { "id": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/api/workshop/maps/{id}/upvote", input ?? {}, [{"name":"id","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /locale/{locale}
   */
  getLocaleLocale(input: { "locale": string }, options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/locale/{locale}", input ?? {}, [{"name":"locale","in":"path","required":true}], null, "application/json", [], options)
  },

  /**
   * GET /robots.txt
   */
  getRobotsTxt(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "GET", "/robots.txt", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /webhooks/email/mailgun
   */
  postWebhooksEmailMailgun(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/webhooks/email/mailgun", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /webhooks/email/postmark
   */
  postWebhooksEmailPostmark(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/webhooks/email/postmark", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /webhooks/email/sendgrid
   */
  postWebhooksEmailSendgrid(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/webhooks/email/sendgrid", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /webhooks/email/ses
   */
  postWebhooksEmailSes(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/webhooks/email/ses", {}, [], null, "application/json", [], options)
  },

  /**
   * POST /webhooks/payments
   */
  postWebhooksPayments(options?: RequestOptions): Promise<ApiResult<Record<string, unknown>>> {
    return request(config, "POST", "/webhooks/payments", {}, [], null, "application/json", [], options)
  },
  }
}
export type Client = ReturnType<typeof createClient>
