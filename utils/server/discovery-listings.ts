// Keep feed and sitemap slug candidates in the same newest-first order.
export const discoveryListingsSql = `SELECT pe.id, pe.pubkey, pe.created_at, pe.title,
                pe.kind, pe.tags, pe.content
         FROM (
           SELECT DISTINCT ON (p.pubkey, d.d_tag)
             p.id, p.pubkey, p.created_at, p.kind, p.tags, p.content,
             (SELECT elem->>1 FROM jsonb_array_elements(p.tags) elem
              WHERE elem->>0 = 'title' LIMIT 1) AS title
           FROM product_events p,
           LATERAL (
             SELECT COALESCE(
               (SELECT elem->>1
                FROM jsonb_array_elements(p.tags) elem
                WHERE elem->>0 = 'd'
                LIMIT 1),
               p.id
             ) AS d_tag
           ) d
           WHERE p.kind = 30402
           ORDER BY p.pubkey, d.d_tag, p.created_at DESC, p.id DESC
         ) pe
         ORDER BY pe.created_at DESC, pe.id DESC
         LIMIT 2000`;

// RSS only needs slug collision keys, not listing bodies.
export const discoveryListingSlugCandidatesSql = `SELECT pe.id, pe.pubkey, pe.title
         FROM (
           SELECT DISTINCT ON (p.pubkey, d.d_tag)
             p.id, p.pubkey, p.created_at,
             (SELECT elem->>1 FROM jsonb_array_elements(p.tags) elem
              WHERE elem->>0 = 'title' LIMIT 1) AS title
           FROM product_events p,
           LATERAL (
             SELECT COALESCE(
               (SELECT elem->>1
                FROM jsonb_array_elements(p.tags) elem
                WHERE elem->>0 = 'd'
                LIMIT 1),
               p.id
             ) AS d_tag
           ) d
           WHERE p.kind = 30402
           ORDER BY p.pubkey, d.d_tag, p.created_at DESC, p.id DESC
         ) pe
         ORDER BY pe.created_at DESC, pe.id DESC
         LIMIT 2000`;
