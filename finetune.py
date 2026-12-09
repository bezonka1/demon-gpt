#!/usr/bin/env python3
"""Demon GPT — Fine-tuning con QLoRA (unsloth).

Toma las entradas de data/knowledge.json y fine-tunea el modelo base.
Requiere:  pip install unsloth
Genera:    models/demon-gpt-finetuned.gguf

Uso:  python3 finetune.py
"""

import json
from pathlib import Path

DATA = Path(__file__).parent / "data"
OUT = Path(__file__).parent / "models"
KB = DATA / "knowledge.json"


def build_dataset():
    entries = json.loads(KB.read_text()) if KB.exists() else []
    if len(entries) < 3:
        print(f"Solo hay {len(entries)} entradas. Agrega al menos 3 desde la UI.")
        raise SystemExit(1)

    rows = []
    for e in entries:
        rows.append({
            "instruction": e["instruction"],
            "input": "",
            "output": e["response"],
        })
    print(f"Dataset: {len(rows)} ejemplos")
    return rows


def main():
    print("=== Demon GPT Fine-tuning ===\n")
    dataset = build_dataset()

    from unsloth import FastLanguageModel
    from trl import SFTTrainer
    from transformers import TrainingArguments
    from datasets import Dataset

    model, tokenizer = FastLanguageModel.from_pretrained(
        "unsloth/Qwen2.5-0.5B-Instruct",
        max_seq_length=2048,
        load_in_4bit=True,
    )

    model = FastLanguageModel.get_peft_model(
        model,
        r=16,
        lora_alpha=16,
        lora_dropout=0,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                         "gate_proj", "up_proj", "down_proj"],
    )

    TEMPLATE = """<|im_start|>system
Eres Demon GPT, un asistente local.<|im_end|>
<|im_start|>user
{instruction}{input}<|im_end|>
<|im_start|>assistant
{output}<|im_end|>"""

    def fmt(row):
        inp = ("\n" + row["input"]) if row["input"] else ""
        return {"text": TEMPLATE.format(instruction=row["instruction"], input=inp, output=row["output"])}

    ds = Dataset.from_list(dataset).map(fmt)

    trainer = SFTTrainer(
        model=model,
        tokenizer=tokenizer,
        train_dataset=ds,
        dataset_text_field="text",
        max_seq_length=2048,
        args=TrainingArguments(
            output_dir=str(OUT / "checkpoints"),
            per_device_train_batch_size=2,
            gradient_accumulation_steps=4,
            num_train_epochs=3,
            learning_rate=2e-4,
            fp16=True,
            logging_steps=1,
            warmup_steps=5,
            save_strategy="no",
        ),
    )

    print("\nEntrenando...\n")
    trainer.train()

    out_gguf = str(OUT / "demon-gpt-finetuned")
    print(f"\nExportando a GGUF en {out_gguf}...")
    model.save_pretrained_gguf(out_gguf, tokenizer, quantization_method="q4_k_m")

    final = OUT / "demon-gpt-finetuned-unsloth.Q4_K_M.gguf"
    if final.exists():
        print(f"\nModelo listo: {final}")
        print("Para usarlo, renombralo o muevelo:")
        print(f"  mv {final} {OUT}/qwen2.5-0.5b-instruct-q4_k_m.gguf")
    else:
        print(f"\nRevisa {OUT / 'demon-gpt-finetuned'} para el archivo .gguf")

    print("\nFine-tuning completado.")


if __name__ == "__main__":
    main()
