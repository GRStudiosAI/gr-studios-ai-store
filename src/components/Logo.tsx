import React from 'react';

interface LogoProps {
  className?: string;
}

export const Logo = ({
  className = "w-10 h-10"
}: LogoProps) => {
  return (
    <div
      className={`${className} flex items-center justify-center shrink-0`}
    >
      <img
        src={`${import.meta.env.BASE_URL}android-chrome-192x192.png`}
        alt="GR Studios Logo"
        draggable={false}
        className="w-full h-full object-contain site-logo"
        style={{
          filter: 'none',
          mixBlendMode: 'normal',
          opacity: 1,
          transform: 'none',
          WebkitFilter: 'none',
        }}
      />
    </div>
  );
};