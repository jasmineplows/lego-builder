const COLORS = ["#e3000b", "#ffcf00", "#006cb7", "#00852b", "#fe8a18"];

/** Bricks stacking up, one after another, while the design is being made. */
export default function BuildingAnimation() {
  return (
    <div className="relative h-44 w-40" aria-hidden>
      {COLORS.map((c, i) => (
        <svg
          key={c}
          className="stack-brick absolute left-1/2"
          style={{ bottom: i * 30, marginLeft: i % 2 ? -46 : -34, animationDelay: `${i * 0.35}s`, animationFillMode: "both" }}
          width="80"
          height="36"
          viewBox="0 0 80 36"
        >
          <rect x="2" y="10" width="76" height="24" rx="4" fill={c} />
          {[8, 30, 52].map((x) => (
            <rect key={x} x={x} y="3" width="18" height="9" rx="3" fill={c} />
          ))}
          <rect x="2" y="10" width="76" height="24" rx="4" fill="none" stroke="rgba(0,0,0,.2)" strokeWidth="2" />
        </svg>
      ))}
    </div>
  );
}
