// Content script for scraping current SAP page (optional)
console.log('SAP RAG content script loaded');

// This can be used to extract content from current SAP page
function extractPageContent() {
    const content = document.querySelector('main, article, .content, .documentation-content') || document.body;
    return {
        title: document.title,
        url: window.location.href,
        content: content.innerText.substring(0, 5000),
        timestamp: new Date().toISOString()
    };
}

// Listen for messages from popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'extractContent') {
        sendResponse(extractPageContent());
    }
});