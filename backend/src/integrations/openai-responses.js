class OpenAIResponsesClient {
  constructor({ apiKey, model, fetchResponse = fetch }) {
    this.apiKey = apiKey;
    this.model = model;
    this.fetchResponse = fetchResponse;
  }

  get configured() {
    return Boolean(this.apiKey);
  }

  async respond(request, signal) {
    const response = await this.fetchResponse("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...request, model: this.model, store: false }),
      signal,
    });
    if (!response.ok) throw new Error(`OpenAI request failed (${response.status})`);
    return response.json();
  }
}

module.exports = OpenAIResponsesClient;
