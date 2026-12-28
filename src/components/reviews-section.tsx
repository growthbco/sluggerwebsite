import reviewsData from "@/data/reviews.json";
import styles from "./home-sections.module.css";

// Keep the original selection of five-star comments and the aggregate across
// all ratings. Native disclosure keeps the rest accessible without JavaScript.
const reviews = reviewsData.reviews
  .filter((review) => review.stars === 5 && review.comment.trim())
  .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
const highlights = reviews.slice(0, 3);
const remaining = reviews.slice(3);

const monthYear = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", month: "long", year: "numeric",
});

function ReviewList({ entries }: { entries: typeof reviews }) {
  return (
    <div className={styles.quotes}>
      {entries.map(({ name, date, comment, stars }) => (
        <figure key={name + date}>
          <span role="img" aria-label={`${stars} out of 5 stars`} className={styles.rating}>
            {"★".repeat(stars)}{"☆".repeat(5 - stars)}
          </span>
          <blockquote>{comment}</blockquote>
          <figcaption>{name} · {monthYear.format(new Date(date))}</figcaption>
        </figure>
      ))}
    </div>
  );
}

export function ReviewsSection() {
  return (
    <>
      <div className={styles.heading}>
        <h2 id="team-reviews">What teams are saying</h2>
        <p className={styles.score}>
          <strong>{reviewsData.totalRating.toFixed(1)} <span aria-hidden="true">★</span></strong>
          <span>{reviewsData.totalReviews} customer reviews</span>
        </p>
      </div>
      <ReviewList entries={highlights} />
      {remaining.length > 0 && (
        <details className={styles.allReviews}>
          <summary>More five-star reviews</summary>
          <ReviewList entries={remaining} />
        </details>
      )}
    </>
  );
}
