export function DockIcon({ index, admin }: { index: number; admin?: boolean }) {
  return (
    <span aria-hidden className="dock16">
      <svg
        viewBox="0 0 28 28"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {
          [
            <g>
              <path
                className="wash"
                d="M3 12 12 4q2-1.8 4 0l9 8v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"
              />
              <path d="M7 17q3-2 7 0t7 0M7 21q3-2 7 0t7 0" />
              <circle cx="14" cy="11" r="2.4" className="gem" />
            </g>,
            <g>
              <path
                className="wash"
                d="M5 5h18q2 0 2 2v4a3 3 0 0 0 0 6v4q0 2-2 2H5q-2 0-2-2v-4a3 3 0 0 0 0-6V7q0-2 2-2Z"
              />
              <path d="m8 14 2.6 2.6 4.8-5.2M19 8v1m0 4v2m0 4v1" />
            </g>,
            <g>
              <path d="m4 9 14-6q2-1 2 1v5" />
              <rect
                x="3"
                y="8"
                width="21"
                height="16"
                rx="4"
                className="wash"
              />
              <path fill="white" d="M25 13h-6a3 3 0 0 0 0 6h6Z" />
              <path d="M20 16h.3" />
            </g>,
            <g>
              <circle cx="14" cy="9" r="5" className="wash" />
              <path
                className="wash"
                d="M4 22c0-8 20-8 20 0q0 2-3 2H7q-3 0-3-2Z"
              />
            </g>,
            <g>
              <path
                className="wash"
                d="M3 11 6 4h16l3 7q-2 5-7.3 1-3.7 4-7.4 0Q5 16 3 11Z"
              />
              <path d="M5 15v9h18v-9M11 24v-6h6v6M11 5l-1 6m7-6 1 6" />
            </g>,
            admin ? (
              <g>
                <path
                  className="wash"
                  d="M14 3 4 7v6q0 8 10 12 10-4 10-12V7Z"
                />
                <path d="m9 14 3.5 3.5 6-7" />
              </g>
            ) : (
              <g>
                <path d="M4 15v-2a10 10 0 1 1 20 0v6q0 6-10 5" />
                <rect
                  x="3"
                  y="13"
                  width="6"
                  height="8"
                  rx="2"
                  className="wash"
                />
                <rect
                  x="19"
                  y="13"
                  width="6"
                  height="8"
                  rx="2"
                  className="wash"
                />
              </g>
            ),
          ][index]
        }
      </svg>
    </span>
  );
}
