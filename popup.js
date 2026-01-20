// Main SAP Assistant Application
class SAPAssistant {
    constructor() {
        this.initializeElements();
        this.loadConfig(); // Check saved keys on load
        this.setupEventListeners();
    }

    initializeElements() {
        // Config Elements
        this.configToggleBtn = document.getElementById('configToggleBtn');
        this.configForm = document.getElementById('configForm');
        this.saveConfigBtn = document.getElementById('saveConfig');
        this.googleApiKeyInput = document.getElementById('googleApiKey');
        this.searchEngineIdInput = document.getElementById('searchEngineId');
        this.geminiApiKeyInput = document.getElementById('geminiApiKey');

        // Q&A Elements
        this.questionInput = document.getElementById('questionInput');
        this.askButton = document.getElementById('askButton');
        this.resultsDiv = document.getElementById('results');
        this.progressContainer = document.getElementById('progressContainer');
        this.progressFill = document.getElementById('progressFill');
        this.progressText = document.getElementById('progressText');
    }

    loadConfig() {
        chrome.storage.local.get(['googleApiKey', 'searchEngineId', 'geminiApiKey'], (result) => {
            // Populate inputs if data exists
            if (result.googleApiKey) this.googleApiKeyInput.value = result.googleApiKey;
            if (result.searchEngineId) this.searchEngineIdInput.value = result.searchEngineId;
            if (result.geminiApiKey) this.geminiApiKeyInput.value = result.geminiApiKey;

            // If all keys exist, set button to Green/Saved state
            if (result.googleApiKey && result.searchEngineId && result.geminiApiKey) {
                this.setKeysSavedState(true);
            }
        });
    }

    setKeysSavedState(isSaved) {
        if (isSaved) {
            this.configToggleBtn.classList.add('saved');
            this.configToggleBtn.textContent = 'Your API Key is Saved';
            this.configForm.style.display = 'none'; // Hide form after saving
        } else {
            this.configToggleBtn.classList.remove('saved');
            this.configToggleBtn.textContent = 'Add Your Key';
        }
    }

    setupEventListeners() {
        // Toggle Config Form
        this.configToggleBtn.addEventListener('click', () => {
            if (this.configForm.style.display === 'none') {
                this.configForm.style.display = 'block';
                this.configToggleBtn.textContent = 'Close Settings';
            } else {
                this.configForm.style.display = 'none';
                // Reset text based on whether keys are actually saved
                this.loadConfig(); 
            }
        });

        // Save Configuration
        this.saveConfigBtn.addEventListener('click', () => {
            const config = {
                googleApiKey: this.googleApiKeyInput.value.trim(),
                searchEngineId: this.searchEngineIdInput.value.trim(),
                geminiApiKey: this.geminiApiKeyInput.value.trim()
            };

            if (!config.googleApiKey || !config.searchEngineId || !config.geminiApiKey) {
                alert('Please fill in all API fields.');
                return;
            }

            chrome.storage.local.set(config, () => {
                this.setKeysSavedState(true);
            });
        });

        // Search Trigger
        this.askButton.addEventListener('click', () => this.processQuestion());
        this.questionInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.processQuestion();
        });
    }

    async processQuestion() {
        const question = this.questionInput.value.trim();
        if (!question) {
            alert('Please enter a question');
            return;
        }

        // Validate API Keys before searching
        const config = await new Promise(resolve => chrome.storage.local.get(['googleApiKey', 'searchEngineId', 'geminiApiKey'], resolve));
        if (!config.googleApiKey || !config.searchEngineId || !config.geminiApiKey) {
            alert('Please configure your API keys first.');
            this.configForm.style.display = 'block';
            return;
        }

        this.showProgress(true);
        this.resultsDiv.innerHTML = ''; // Clear previous results

        try {
            const searchResults = await this.searchSAP(question, config);
            
            if (searchResults.length === 0) {
                this.showResults('No relevant SAP documentation found.');
                this.showProgress(false);
                return;
            }

            this.updateProgress(50, 'Reading content...');
            const pagesContent = await this.fetchPages(searchResults);
            
            if (pagesContent.filter(c => c.text).length === 0) {
                this.showResults('Could not retrieve content from pages.');
                this.showProgress(false);
                return;
            }

            this.updateProgress(80, 'Generating answer...');
            const answer = await this.generateAnswer(question, pagesContent, config.geminiApiKey);
            
            this.updateProgress(100, 'Done!');
            setTimeout(() => this.showProgress(false), 500);
            this.showResults(answer, searchResults);
            
        } catch (error) {
            console.error('Error:', error);
            this.showResults(`Error: ${error.message}`);
            this.showProgress(false);
        }
    }

    async searchSAP(question, config) {
        // Helper function to perform a search and return results
        const performSearch = async (query) => {
            const searchUrl = `https://www.googleapis.com/customsearch/v1?key=${config.googleApiKey}&cx=${config.searchEngineId}&q=${encodeURIComponent(query)}&num=5`;
            const response = await fetch(searchUrl);
            if (!response.ok) throw new Error(`Search API error: ${response.statusText}`);
            const data = await response.json();
            return (data.items || []).map(item => ({
                title: item.title,
                link: item.link,
                snippet: item.snippet,
                displayLink: item.displayLink
            }));
        };

        // Always search SAP sites first.
        this.updateProgress(25, 'Searching SAP sites...');
        const siteFilter = 'site:help.sap.com OR site:community.sap.com';
        const siteQuery = `${siteFilter} ${question}`;
        const siteResults = await performSearch(siteQuery);
        
        if (siteResults.length > 0) {
            return siteResults;
        }

        // Fallback to general web search if no results on SAP sites.
        this.updateProgress(35, 'No results on SAP sites, expanding to web...');
        const webResults = await performSearch(question);
        return webResults;
    }

    async fetchPages(searchResults) {
        // Use Promise.all to fetch in parallel
        const fetchPromises = searchResults.map(async (result) => {
            try {
                // Using allorigins.win as a CORS proxy
                const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(result.link)}`;
                const response = await fetch(proxyUrl);
                if (!response.ok) {
                    throw new Error(`Proxy request failed: ${response.statusText}`);
                }
                const responseText = await response.text();

                // allorigins is supposed to return JSON. If it's HTML, the proxy itself probably failed.
                if (responseText.trim().startsWith('<')) {
                    throw new Error('Proxy returned an HTML error page instead of JSON content.');
                }
                
                const data = JSON.parse(responseText);
                
                if (data.contents) {
                    return {
                        ...result,
                        text: this.cleanHTML(data.contents)
                    };
                }
            } catch (error) {
                console.warn(`Failed to fetch ${result.link}:`, error);
            }
            return { ...result, text: '' };
        });

        return await Promise.all(fetchPromises);
    }

    cleanHTML(html) {
        const temp = document.createElement('div');
        temp.innerHTML = html;
        
        // Remove junk elements
        const unwanted = ['script', 'style', 'nav', 'header', 'footer', 'aside', 'iframe', '.cookie-banner', '#onetrust-banner-sdk'];
        unwanted.forEach(selector => {
            temp.querySelectorAll(selector).forEach(el => el.remove());
        });
        
        return temp.textContent
            .replace(/\s+/g, ' ')
            .trim()
            .substring(0, 4000); // Limit context size per page
    }

    async generateAnswer(question, pagesContent, geminiApiKey) {
        const context = pagesContent
            .filter(page => page.text && page.text.length > 50) // Filter empty or very short pages
            .map((page, index) => `[[Source ${index + 1}]] Title: ${page.title}\nContent: ${page.text}`)
            .join('\n\n');
        
        const prompt = `You are an SAP Expert Assistant. Answer the user's question using ONLY the provided context. 
        
User Question: "${question}"

Context from Search Results:
${context}

Instructions:
1. Answer clearly and concisely.
2. If the context contains the answer, cite the source number (e.g., [1]).
3. If the context does not contain the answer, state that you couldn't find the information in the search results.
4. Format with bolding for key terms.`;

        const requestBody = {
            contents: [{
                parts: [{ text: prompt }]
            }],
            generationConfig: {
                temperature: 0.3,
                maxOutputTokens: 1024
            }
        };

        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash-latest:generateContent?key=${geminiApiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(requestBody)
            }
        );

        if (!response.ok) throw new Error(`Gemini API error: ${response.status}`);
        
        const data = await response.json();
        return data.candidates?.[0]?.content?.parts?.[0]?.text || 'No answer generated.';
    }

    showResults(answer, sources = null) {
        if (sources) {
            const sourcesHTML = sources.map((source, index) => `
                <div class="source-item">
                    <a href="${source.link}" target="_blank" class="source-link">
                        [${index + 1}] ${source.title}
                    </a>
                </div>
            `).join('');
            
            this.resultsDiv.innerHTML = `
                <div class="answer-section">
                    <h3>💡 Answer</h3>
                    <div class="answer-content">${this.formatAnswer(answer)}</div>
                </div>
                <div class="answer-section">
                    <h3>📚 Sources Used</h3>
                    <div class="source-list">${sourcesHTML}</div>
                </div>
            `;
        } else {
            this.resultsDiv.innerHTML = `
                <div class="answer-section">
                    <div class="answer-content">${answer}</div>
                </div>
            `;
        }
    }

    formatAnswer(text) {
        // Simple Markdown-ish formatting
        return text
            .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>') // Bold
            .replace(/\n/g, '<br>'); // Newlines
    }

    updateProgress(percentage, message) {
        this.progressFill.style.width = `${percentage}%`;
        this.progressText.textContent = message;
    }

    showProgress(show) {
        this.progressContainer.style.display = show ? 'block' : 'none';
        this.askButton.disabled = show;
    }
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    new SAPAssistant();
});
