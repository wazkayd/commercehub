import styles from "./StoreFooter.module.css";

export function StoreFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <p className={styles.brand}>CommerceHub</p>
        <p className={styles.notice}>
          Demonstration store. Products and prices are fictional, and checkout runs in payment test mode: no real
          money is taken.
        </p>
      </div>
    </footer>
  );
}
