import { pageCount } from "@commercehub/contracts";
import Link from "next/link";
import { DateTime } from "@/components/orders/OrderStatusBadge";
import { fetchReviews } from "@/lib/server/storefront";
import { ReviewForm } from "./ReviewForm";
import styles from "./Reviews.module.css";
import { Stars } from "./Stars";

interface ReviewsProps {
  slug: string;
  productName: string;
  page: number;
}

/** Customer reviews for one product: the average, how ratings are spread, and the reviews themselves. */
export async function Reviews({ slug, productName, page }: ReviewsProps) {
  const result = await fetchReviews(slug, page);

  return (
    <section id="reviews" aria-labelledby="reviews-title" className={styles.section}>
      <h2 id="reviews-title" className={styles.title}>
        Customer reviews
      </h2>

      {!result.ok ? (
        <p className={styles.muted}>Reviews could not be loaded right now.</p>
      ) : (
        <div className={styles.layout}>
          <div className={styles.aside}>
            {result.data.summary ? (
              <>
                <p className={styles.average}>
                  {result.data.summary.average.toFixed(1)} <span className={styles.outOf}>out of 5</span>
                </p>
                <Stars value={result.data.summary.average} />
                <p className={styles.muted}>
                  Based on {result.data.summary.count === 1 ? "1 review" : `${result.data.summary.count} reviews`} from
                  customers who received this product.
                </p>
                <ul className={styles.distribution} aria-label="Ratings breakdown">
                  {[5, 4, 3, 2, 1].map((stars) => {
                    const count = result.data.distribution[stars - 1] ?? 0;
                    const share = (count / result.data.summary!.count) * 100;
                    return (
                      <li key={stars} className={styles.bar}>
                        <span>
                          {stars} <span aria-hidden="true">★</span>
                          <span className="visually-hidden"> star{stars === 1 ? "" : "s"}</span>
                        </span>
                        {/* The track is a lighter step of the fill, so the bar reads as part of a whole. */}
                        <span className={styles.barTrack} aria-hidden="true">
                          <span className={styles.barFill} style={{ width: `${share}%` }} />
                        </span>
                        <span className={styles.barCount}>{count}</span>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className={styles.muted}>No reviews yet. Reviews come only from customers who have received this product.</p>
            )}
            <ReviewForm slug={slug} productName={productName} />
          </div>

          <div>
            {result.data.reviews.items.length > 0 ? (
              <ul className={styles.list}>
                {result.data.reviews.items.map((review) => (
                  <li key={review.id} className={styles.review}>
                    <div className={styles.reviewHead}>
                      <Stars value={review.rating} size="small" />
                      <span className="visually-hidden">{review.rating} out of 5</span>
                      <span className={styles.author}>{review.authorName}</span>
                      <span className={styles.muted}>
                        <DateTime value={review.createdAt} dateOnly />
                      </span>
                    </div>
                    {/* Rendered as text: nothing a customer types is ever treated as markup. */}
                    {review.body ? <p className={styles.body}>{review.body}</p> : null}
                  </li>
                ))}
              </ul>
            ) : null}

            {pageCount(result.data.reviews.total, result.data.reviews.pageSize) > 1 ? (
              <nav aria-label="Review pages" className={styles.pager}>
                {page > 1 ? (
                  <Link href={page === 2 ? `/products/${slug}#reviews` : `/products/${slug}?reviews=${page - 1}#reviews`} rel="prev">
                    Newer reviews
                  </Link>
                ) : null}
                {page < pageCount(result.data.reviews.total, result.data.reviews.pageSize) ? (
                  <Link href={`/products/${slug}?reviews=${page + 1}#reviews`} rel="next">
                    Older reviews
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
