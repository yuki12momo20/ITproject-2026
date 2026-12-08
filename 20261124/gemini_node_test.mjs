import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({});

const response = await ai.models.generateContent({
  model: "gemini-3.5-flash-lite",
  contents: "Node.js からの疎通テストです。",
});

console.log(response.text);
