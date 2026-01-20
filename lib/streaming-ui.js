// ============================================
// STREAMING UI MANAGER
// Handles real-time streaming display
// ============================================

export class StreamingSummarizer {
    constructor(outputElement, summaryLength, onFirstChunk) {
        this.outputElement = outputElement;
        this.currentText = '';
        this.isStreaming = false;
        this.summaryLength = summaryLength;
        this.onFirstChunk = onFirstChunk;
        this.firstChunkReceived = false;
    }

    setSummaryLength(length) {
        this.summaryLength = length;
    }

    appendText(text) {
        if (!this.firstChunkReceived && text) {
            this.firstChunkReceived = true;
            if (this.onFirstChunk) {
                this.onFirstChunk();
            }
        }
        this.currentText += text;
        this.render();
    }

    render() {
        const cursor = this.isStreaming ? '<span class="streaming-cursor">▌</span>' : '';
        this.outputElement.innerHTML = `
            <div class="summary-content">
                ${this.formatText(this.currentText)}${cursor}
            </div>
        `;
        
        // Auto-scroll to bottom
        this.outputElement.scrollTop = this.outputElement.scrollHeight;
    }

    formatText(text) {
        const lines = text.split('\n');
        const processedLines = [];
        let inList = false;
        let listType = ''; // 'ol' or 'ul'

        for (const line of lines) {
            let processedLine = line.trim();

            // Ignore empty lines between list items
            if (!processedLine) {
                if (inList) continue; // Don't add <br> inside a list
                processedLines.push('<br>');
                continue;
            }
            
            // Determine list type based on summary length
            const desiredListType = (this.summaryLength === '5' || this.summaryLength === '10') ? 'ol' : 'ul';
            const isBullet = /^[•*-]\s/.test(processedLine);

            if (isBullet) {
                // Start a new list if we're not in one, or if the type changes
                if (!inList || listType !== desiredListType) {
                    if (inList) { // Close previous list if type is changing
                        processedLines.push(`</${listType}>`);
                    }
                    listType = desiredListType;
                    const listClass = listType === 'ol' ? 'numbered-summary' : 'bullet-summary';
                    processedLines.push(`<${listType} class="${listClass}">`);
                    inList = true;
                }
                
                // Process the list item
                let listItem = processedLine.replace(/^[•*-]\s/, '');
                listItem = listItem
                    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
                    .replace(/\*(.*?)\*/g, '<em>$1</em>');
                processedLines.push(`<li>${listItem}</li>`);

            } else {
                // If we were in a list, close it
                if (inList) {
                    processedLines.push(`</${listType}>`);
                    inList = false;
                }
                
                // Process as a heading or paragraph
                if (processedLine.startsWith('# ')) {
                    processedLines.push(`<h3>${processedLine.substring(2)}</h3>`);
                } else if (processedLine.startsWith('## ')) {
                    processedLines.push(`<h4>${processedLine.substring(3)}</h4>`);
                } else {
                    let paragraph = processedLine
                        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
                        .replace(/\*(.*?)\*/g, '<em>$1</em>');
                    processedLines.push(`<p>${paragraph}</p>`);
                }
            }
        }

        // Close any open list at the end
        if (inList) {
            processedLines.push(`</${listType}>`);
        }

        return processedLines.join('\n');
    }

    clear() {
        this.currentText = '';
        this.outputElement.innerHTML = '';
        this.firstChunkReceived = false;
    }
}