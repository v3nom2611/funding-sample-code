import React from 'react';

const NetflixApp = () => {
    // The wrapper div is created and managed by the content script (netflix_index.jsx).
    // This component simply renders the buttons that go inside it.
    return (
        <>
            <button
                className="nf-ext-btn"
                id="nf-ext-custom-caption"
                title="Custom Caption"
                onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); console.info(`[Funlingo-Netflix] Custom Caption clicked`); }}
            >
                Custom Caption
            </button>
            <button
                className="nf-ext-btn"
                id="nf-ext-translate"
                title="Translate"
                onClick={(ev) => { ev.stopPropagation(); ev.preventDefault(); console.info(`[Funlingo-Netflix] Translate clicked`); }}
            >
                Translate
            </button>
        </>
    );
};

export default NetflixApp;
