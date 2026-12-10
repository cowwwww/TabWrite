'use client'

import { useState } from 'react'


interface SettingsPanelProps {
  backendUrl: string
  onBackendUrlChange: (backendUrl: string) => void
  aiTone: string
  onAiToneChange: (tone: string) => void
  onClose: () => void
}

export default function SettingsPanel({
  backendUrl,
  onBackendUrlChange,
  aiTone,
  onAiToneChange,
  onClose,
}: SettingsPanelProps) {
  const [nextBackendUrl, setNextBackendUrl] = useState(backendUrl)
  const [apiKey, setApiKey] = useState(() => {
    if (typeof window === 'undefined') return ''
    return localStorage.getItem('tabwrite_api_key') ?? ''
  })
  const [claudeApiKey, setClaudeApiKey] = useState(() => {
    if (typeof window === 'undefined') return ''
    return localStorage.getItem('tabwrite_claude_api_key') ?? ''
  })
  const [chatModel, setChatModel] = useState(() => {
    if (typeof window === 'undefined') return 'gpt'
    return localStorage.getItem('tabwrite_ai_chat_model') ?? 'gpt'
  })
  const [tone, setTone] = useState(aiTone)

  const saveSettings = () => {
    const normalizedBackendUrl = nextBackendUrl.trim().replace(/\/+$/, '')
    onBackendUrlChange(normalizedBackendUrl)
    onAiToneChange(tone)

    if (typeof window !== 'undefined') {
      localStorage.setItem('tabwrite_backend_url', normalizedBackendUrl)
      localStorage.setItem('tabwrite_api_key', apiKey.trim())
      localStorage.setItem('tabwrite_claude_api_key', claudeApiKey.trim())
      localStorage.setItem('tabwrite_ai_chat_model', chatModel)
      localStorage.setItem('tabwrite_ai_tone', tone)
    }
    onClose()
  }

  return (
    <div className="settings-overlay" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="settings-panel">
        <h3>TabWrite Settings</h3>

        <label className="settings-label" htmlFor="backend-url">
          Backend URL <span style={{fontSize: '0.8em', color: '#888'}}>(leave empty to use built-in API)</span>
        </label>
        <input
          id="backend-url"
          className="settings-input"
          value={nextBackendUrl}
          onChange={(event) => setNextBackendUrl(event.target.value)}
          placeholder="Leave empty for built-in API"
        />

        <label className="settings-label" htmlFor="api-key">
          OpenAI API key <span style={{fontSize: '0.8em', color: '#888'}}>(saved locally)</span>
        </label>
        <input
          id="api-key"
          className="settings-input"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          placeholder="sk-..."
          type="password"
        />

        <label className="settings-label" htmlFor="claude-api-key">
          Claude API key <span style={{fontSize: '0.8em', color: '#888'}}>(optional)</span>
        </label>
        <input
          id="claude-api-key"
          className="settings-input"
          value={claudeApiKey}
          onChange={(event) => setClaudeApiKey(event.target.value)}
          placeholder="sk-ant-..."
          type="password"
        />

        <label className="settings-label" htmlFor="chat-model">
          AI Chat Model
        </label>
        <select
          id="chat-model"
          className="settings-input"
          value={chatModel}
          onChange={(event) => setChatModel(event.target.value)}
          style={{ cursor: 'pointer' }}
        >
          <option value="gpt">GPT / OpenAI</option>
          <option value="claude">Claude / Anthropic</option>
        </select>

        <label className="settings-label" htmlFor="ai-tone">
          AI Writing Tone
        </label>
        <select
          id="ai-tone"
          className="settings-input"
          value={tone}
          onChange={(event) => setTone(event.target.value)}
          style={{ cursor: 'pointer' }}
        >
          <optgroup label="General">
            <option value="">Default (Auto)</option>
            <option value="formal">Formal / Professional</option>
            <option value="academic">Academic / 学术</option>
            <option value="casual">Casual / Conversational</option>
            <option value="creative">Creative / Expressive</option>
          </optgroup>
          <optgroup label="Domain-Specific">
            <option value="legal">Law / Legal 法律</option>
            <option value="medical">Medical / Clinical 医学</option>
            <option value="business">Business / Finance 商业</option>
            <option value="tech">Technical / Engineering 技术</option>
            <option value="science">Science / Research 科研</option>
          </optgroup>
        </select>
        <p className="settings-hint">
          Controls the tone, domain knowledge, and accuracy of AI predictions and grammar. Domain-specific modes provide factual, research-backed suggestions.
        </p>

        <div className="settings-actions">
          <button type="button" className="toolbar-button ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="toolbar-button" onClick={saveSettings}>
            Save
          </button>
        </div>
      </div>
    </div>
  )
}
